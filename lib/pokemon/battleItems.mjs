export const BATTLE_ITEM_EFFECTS = {
  xattack: { name: "X Attack", description: "Raises attack by 50% until this battle ends.", apply: p => ({ attack: Math.floor((p.attack || 10) * 1.5) }) },
  xspatk: { name: "X Sp. Atk", description: "Raises move damage by 30% until this battle ends.", apply: p => ({ attack: Math.floor((p.attack || 10) * 1.3) }) },
  xdefense: { name: "X Defense", description: "Raises defense by 50% until this battle ends.", apply: p => ({ defense: Math.floor((p.defense || 10) * 1.5) }) },
  xspdef: { name: "X Sp. Def", description: "Raises defense by 30% until this battle ends.", apply: p => ({ defense: Math.floor((p.defense || 10) * 1.3) }) },
  xspeed: { name: "X Speed", description: "Gives a 50% chance to dodge the next incoming hit.", apply: () => ({ dodgeNextHit: true }) },
  xaccuracy: { name: "X Accuracy", description: "Adds 20 points to the next move's accuracy.", apply: () => ({ accuracyBonus: 20 }) },
  guardspec: { name: "Guard Spec.", description: "Blocks the next battle status effect.", apply: () => ({ guardSpec: true }) },
  direhit: { name: "Dire Hit", description: "Makes the next damaging move a critical hit.", apply: () => ({ criticalNext: true }) },
};
export function applyBattleItem(pokemon, itemId) {
  const item = BATTLE_ITEM_EFFECTS[itemId];
  if (!item) return { ok: false, reason: "unknown" };
  const uses = Array.isArray(pokemon.battleItemUses) ? pokemon.battleItemUses : [];
  if (uses.includes(itemId)) return { ok: false, reason: "already-used", item };
  return { ok: true, item, pokemon: { ...pokemon, ...item.apply(pokemon), battleItemUses: [...uses, itemId] } };
}
