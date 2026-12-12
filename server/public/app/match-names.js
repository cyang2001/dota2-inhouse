const genericControls = new Map([
  ['stunned', '眩晕（技能未记录）'],
  ['bashed', '重击（具体来源未记录）'],
  ['eul_cyclone', '吹风'],
]);

const controlAliases = new Map([
  ['monkey_king_boundless_strike_stun', ['monkey_king_boundless_strike', '眩晕']],
  ['spiritbreaker_greater_bash_knockback', ['spirit_breaker_greater_bash', '击退']],
  ['batrider_flaming_lasso_damage', ['batrider_flaming_lasso', '伤害效果']],
  ['rattletrap_cog_push', ['rattletrap_power_cogs', '击退']],
  ['puck_coil_break_stun', ['puck_dream_coil', '挣脱眩晕']],
]);

export function matchNames(catalog, patch) {
  const ids = catalog?.ids[patch] ?? {};
  const shared = catalog?.shared ?? {};
  const labels = catalog?.labels ?? {};
  const label = (key) => Object.hasOwn(labels, key) ? labels[key] : undefined;
  const idKey = (code) => ids[code] ?? shared[code];

  return {
    control(value) {
      if (!value) return '—';
      const effect = value.replace(/^modifier_/, '');
      const generic = genericControls.get(effect);
      if (generic) return generic;
      const [skill, detail] = controlAliases.get(effect) ?? [effect];
      const text = label(skill);
      return text && detail ? `${text}（${detail}）` : text ?? effect;
    },
    skill(value, hero) {
      if (value == null || value === '') return '—';
      const code = String(value);
      if (!/^\d+$/.test(code)) return label(code) ?? code;
      const key = idKey(code);
      if (Array.isArray(key)) {
        const prefix = `specialbonusunique${hero?.replaceAll('_', '') ?? 'unknown'}`;
        const candidates = key.filter(name => name.replaceAll('_', '').startsWith(prefix));
        return (candidates.length === 1 ? label(candidates[0]) : null) ?? `技能 ${code}`;
      }
      return label(key) ?? `技能 ${code}`;
    },
    item(value) {
      if (value == null || value === '') return '—';
      const code = String(value);
      if (/^\d+$/.test(code)) {
        const record = idKey(code);
        const keys = Array.isArray(record) ? record.filter(key => key.startsWith('item_')) : [record];
        return (keys.length === 1 ? label(keys[0]) : null) ?? code;
      }
      const key = code.startsWith('item_') ? code : `item_${code}`;
      return label(key) ?? code;
    },
  };
}
