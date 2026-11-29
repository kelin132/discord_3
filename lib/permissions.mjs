import { existsSync, readFileSync, writeFileSync, mkdirSync } from "fs";
import path from "path";
import { getDb } from "./mongo.mjs";
import { identityQuery } from "./identity.mjs";
import { matchesOwnerPhone } from "./ownerIdentity.mjs";

const MODS_FILE = path.resolve("data", "discord_mods.json");
const PERMISSION_CACHE_TTL_MS = 5_000;
const permissionCache = new Map();

function getOwnerId(passedParam = "") {
  return passedParam || process.env.DISCORD_OWNER_ID || "";
}

function jidToNum(jid = "") {
  return String(jid).split("@")[0].split(":")[0].replace(/\D/g, "");
}

/**
 * Compatibility helper for the shared WhatsApp Pokémon modules.
 * Discord does not call this path, but exporting it keeps those modules
 * importable when the common plugin directory is scanned.
 */
export async function resolveLid(senderJid, sock, chatId) {
  if (!String(senderJid).endsWith("@lid") || !sock || !String(chatId || "").endsWith("@g.us")) {
    return jidToNum(senderJid);
  }

  try {
    const mapping = sock.signalRepository?.lidMapping;
    if (typeof mapping?.getPNForLID === "function") {
      const resolved = jidToNum(await mapping.getPNForLID(senderJid));
      if (resolved) return resolved;
    }
  } catch {
    // Fall back to group metadata.
  }

  try {
    const metadata = await sock.groupMetadata(chatId);
    const member = metadata.participants?.find((entry) =>
      entry.id === senderJid || entry.jid === senderJid || entry.lid === senderJid
    );
    return jidToNum(member?.id || member?.jid || member?.phoneNumber || senderJid);
  } catch {
    return jidToNum(senderJid);
  }
}

export function getModsData() {
  try {
    if (existsSync(MODS_FILE)) {
      const parsed = JSON.parse(readFileSync(MODS_FILE, "utf8"));
      return Array.isArray(parsed.list) ? parsed.list : [];
    }
  } catch {
    // A malformed optional file should not stop the bot from starting.
  }
  return [];
}

export function getMods() {
  return getModsData().map((entry) => String(entry.id));
}

export function saveModsData(data) {
  try {
    const dir = path.dirname(MODS_FILE);
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    writeFileSync(MODS_FILE, JSON.stringify({ list: data }, null, 2));
  } catch (error) {
    console.error("[permissions] Failed to save mods:", error.message);
  }
}

export function removeModEntriesForIdentity(...identities) {
  const values = identities.map((value) => String(value ?? "")).filter(Boolean);
  const exact = new Set(values);
  const phones = new Set(values
    .filter((value) => !value.startsWith("discord:"))
    .map((value) => jidToNum(value))
    .filter((value) => value.length >= 7));
  const before = getModsData();
  const kept = before.filter((entry) => {
    const value = String(entry?.id ?? entry?.num ?? entry ?? "");
    if (exact.has(value)) return false;
    if (value.startsWith("discord:")) return true;
    const phone = jidToNum(value);
    return !phone || !phones.has(phone);
  });
  if (kept.length !== before.length) saveModsData(kept);
  permissionCache.clear();
  return before.length - kept.length;
}

export function invalidatePermissionCache() {
  permissionCache.clear();
}

export async function getPermissions(senderId, ownerId = "", options = {}) {
  const canonicalOwnerId = getOwnerId(ownerId);
  const sender = String(senderId);
  const discordId = String(options.discordId || "");

  const linkedOwnerPhone = matchesOwnerPhone(
    options.linkedWhatsappId,
    process.env.OWNER_NUMBER,
  );
  if (
    (Boolean(canonicalOwnerId) && (
      sender === String(canonicalOwnerId) ||
      discordId === String(canonicalOwnerId)
    )) ||
    linkedOwnerPhone
  ) {
    return ownerPermissions();
  }

  const cacheKey = `${sender}|${canonicalOwnerId}|${discordId}|${options.linkedAccount ? "linked" : "native"}|${options.linkedWhatsappId || ""}`;
  const cached = permissionCache.get(cacheKey);
  if (cached && Date.now() - cached.createdAt < PERMISSION_CACHE_TTL_MS) {
    return cached.value;
  }

  const mods = getMods();
  let isModByFile =
    mods.includes(sender) ||
    (discordId && (mods.includes(discordId) || mods.includes(`discord:${discordId}`)));

  try {
    const db = getDb();
    const user = await db.collection("users").findOne(
      identityQuery(sender, options.linkedAccount ? false : true),
      {
        projection: {
          staffLevel: 1,
          staffRoleRevokedAt: 1,
          isPremium: 1,
          membershipTier: 1,
          jailed: 1,
          jailUntil: 1,
          staffImmunity: 1,
          banned: 1,
        },
      },
    );

    if (user?.staffRoleRevokedAt) isModByFile = false;
    const staffLevel = Math.max(Number(user?.staffLevel) || 0, isModByFile ? 1 : 0);
    let isJailed = user?.jailed === true;
    const jailUntil = Number(user?.jailUntil || 0);

    if (isJailed && jailUntil > 0 && jailUntil <= Date.now()) {
      isJailed = false;
      await db.collection("users").updateOne(
        identityQuery(sender, true),
        { $set: { jailed: false, jailUntil: null } },
      ).catch(() => {});
    }

    const value = {
      isOwner: false,
      isStaff: staffLevel >= 2,
      isMod: staffLevel >= 1 || isModByFile,
      isPremium: user?.isPremium === true || staffLevel >= 1 || isModByFile,
      membershipTier: user?.membershipTier || "none",
      isJailed,
      isBanned: user?.banned === true,
      moderationStatusAvailable: true,
      staffImmunity: user?.staffImmunity === true || staffLevel >= 2,
      staffLevel,
    };
    permissionCache.set(cacheKey, { createdAt: Date.now(), value });
    return value;
  } catch {
    const value = {
      isOwner: false,
      isStaff: false,
      isMod: isModByFile,
      isPremium: isModByFile,
      membershipTier: "none",
      isJailed: false,
      isBanned: false,
      moderationStatusAvailable: false,
      staffImmunity: false,
      staffLevel: isModByFile ? 1 : 0,
    };
    permissionCache.set(cacheKey, { createdAt: Date.now(), value });
    return value;
  }
}

function ownerPermissions() {
  return {
    isOwner: true,
    isStaff: true,
    isMod: true,
    isPremium: true,
    membershipTier: "premium",
    isJailed: false,
    isBanned: false,
    moderationStatusAvailable: true,
    staffImmunity: true,
    staffLevel: 99,
  };
}
