/**
 * Utilidades de normalización fonética y tolerancia a errores humanos (typos, jerga SMS,
 * palabras desordenadas, falta de tildes o letras repetidas) para español latinoamericano.
 */

const SMS_REPLACEMENTS: [RegExp, string][] = [
  [/\bxfa\b|\bxfavor\b|\bporfa\b|\bpf\b/gi, 'por favor'],
  [/\bxq\b|\bpq\b/gi, 'porque'],
  [/\bx\s+oi\b|\bx\s+hoy\b/gi, 'por hoy'],
  [/\bpa\b/gi, 'para'],
  [/\btb\b|\btmb\b|\btambn\b/gi, 'tambien'],
  [/\boi\b/gi, 'hoy'],
  [/\bsoi\b/gi, 'soy'],
  [/\btoi\b/gi, 'estoy'],
  [/\botroo+\b/gi, 'otro'],
  [/\bdiaa+\b/gi, 'dia'],
  [/\btoo+\b/gi, 'todo'],
  [/\bmnu\b|\bmennu\b/gi, 'menu'],
  [/\bejekutivo\b|\bejcutivo\b/gi, 'ejecutivo'],
  [/\bola\b|\bwenas\b|\bholi\b|\bholis\b/gi, 'hola'],
  [/\bkasa\b/gi, 'casa'],
  [/\bnum\b|\bnro\b|\bcel\b|\btel\b|\btlf\b/gi, 'celular'],
  [/\bdir\b|\bdirec\b|\bdireksion\b/gi, 'direccion'],
  [/\bavda\b|\bav\b/gi, 'avenida'],
  [/\bklle\b|\bkalle\b/gi, 'calle'],
  [/\bq\b|\bke\b/gi, 'que'],
  [/\bkiero\b|\bqiero\b|\bkero\b|\bquier\b/gi, 'quiero'],
  [/\bber\b/gi, 'ver'],
  [/\bplattos?\b|\bplatoss?\b/gi, 'platos'],
  [/\bkisiera\b/gi, 'quisiera'],
  [/\bpresio\b|\bpreico\b|\bpreso\b/gi, 'precio'],
  [/\bkambia\b|\bkmbia\b|\bcanbia\b/gi, 'cambia'],
  [/\bakabo\b|\bakbo\b|\baccabo\b|\bacbo\b/gi, 'acabo'],
  [/\bagoto\b|\bagto\b/gi, 'agoto'],
  [/\bbolvio\b|\bbuelbe\b|\bvuelbe\b/gi, 'volvio'],
  [/\bpausaa+\b|\bpaus\b/gi, 'pausa'],
  [/\bdesaser\b|\bdesacer\b|\bdeshaser\b/gi, 'deshacer'],
  [/\bdezayuno\b|\bdesayno\b|\bdesayunos\b|\bdezayunos\b/gi, 'desayuno'],
  [/\bdolares\b|\bdolar\b|\blucas\b/gi, 'dolares'],
  [/\bglten\b|\bglute\b/gi, 'gluten'],
  [/\bmanda\b|\bmandame\b/gi, 'mandame'],
  [/\bembia\b|\bembiame\b|\benvia\b/gi, 'enviame'],
  [/\bkitame\b|\bkita\b/gi, 'quita'],
  [/\bkolor\b|\bclor\b/gi, 'color'],
  [/\bkurar\b|\brestaur\b/gi, 'restaura'],
  [/\bkafe\b|\bkafecito\b/gi, 'cafe'],
  [/\bay\b/gi, 'hay'],
];

export function collapseRepeatedChars(value: string): string {
  // Collapse 3+ repeated characters down to 1 (e.g. "hoooolaaa" -> "hola", "pausaaa" -> "pausa")
  // Preserve standard Spanish doubles like "ll", "rr", "cc", "ee" when length === 2
  return value.replace(/(.)\1{2,}/gi, '$1');
}

export function basicNormalize(value: string): string {
  const collapsed = collapseRepeatedChars(value)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[¿?¡!.,;:()"]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return collapsed;
}

export function normalizeWithShorthand(value: string): string {
  let out = basicNormalize(value);
  for (const [re, rep] of SMS_REPLACEMENTS) {
    out = out.replace(re, rep);
  }
  return out.replace(/\s+/g, ' ').trim();
}

export function singularizeEs(word: string): string {
  let w = word;
  // Strip common diminutives ("tamalito" -> "tamal", "cafecito" -> "cafe")
  if (w.length > 6 && w.endsWith('cito')) w = w.slice(0, -4);
  else if (w.length > 6 && w.endsWith('cita')) w = w.slice(0, -4);
  else if (w.length > 6 && w.endsWith('ito')) w = w.slice(0, -3);
  else if (w.length > 6 && w.endsWith('ita')) w = w.slice(0, -3);

  if (w.endsWith('ces') && w.length > 4) return `${w.slice(0, -3)}z`;
  if (w.endsWith('es') && w.length > 4) return w.slice(0, -2);
  if (w.endsWith('s') && w.length > 3) return w.slice(0, -1);
  return w;
}

export function phoneticEs(word: string): string {
  let w = basicNormalize(word).replace(/[^a-z0-9]/g, '');
  if (!w) return '';
  // Preserve "ch" before dropping silent h
  w = w.replace(/ch/g, 'C');
  w = w.replace(/ll/g, 'Y');
  w = w.replace(/y/g, 'Y');
  w = w.replace(/h/g, '');
  w = w.replace(/qu([ei])/g, 'k$1');
  w = w.replace(/c([ei])/g, 's$1');
  w = w.replace(/c/g, 'k');
  w = w.replace(/z/g, 's');
  w = w.replace(/v/g, 'b');
  w = w.replace(/w/g, 'u');
  w = w.replace(/g([ei])/g, 'j$1');
  w = w.replace(/gu([ei])/g, 'g$1');
  w = w.replace(/n([pb])/g, 'm$1');
  // Collapse consecutive duplicates in phonetic space
  w = w.replace(/(.)\1+/g, '$1');
  return w;
}

export function damerauDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  if (Math.abs(m - n) > 3) return 4;

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1);
      }
    }
  }
  return dp[m][n];
}

/**
 * Checks whether a noisy input token matches an expected keyword using exact,
 * phonetic Spanish equivalence, or bounded Damerau-Levenshtein distance.
 */
export function fuzzyTokenMatches(inputToken: string, targetToken: string): boolean {
  const a = singularizeEs(basicNormalize(inputToken));
  const b = singularizeEs(basicNormalize(targetToken));
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.length >= 4 && b.length >= 4 && (a.includes(b) || b.includes(a))) {
    // Only allow substring containment if lengths are reasonably close (prevents "a" / "algo" false matches)
    if (Math.abs(a.length - b.length) <= 4 || Math.min(a.length, b.length) >= 5) {
      return true;
    }
  }

  const pa = phoneticEs(a);
  const pb = phoneticEs(b);
  if (pa.length >= 3 && pa === pb) return true;

  if (Math.min(a.length, b.length) >= 4) {
    const rawDist = damerauDistance(a, b);
    const maxRaw = Math.min(a.length, b.length) >= 7 ? 2 : 1;
    if (rawDist <= maxRaw) return true;

    if (Math.min(pa.length, pb.length) >= 4) {
      const phonDist = damerauDistance(pa, pb);
      const maxPhon = Math.min(pa.length, pb.length) >= 7 ? 2 : 1;
      if (phonDist <= maxPhon) return true;
    }
  }

  return false;
}

/**
 * Checks if any token in normalized text fuzzy-matches any of the target stems/words.
 */
export function hasFuzzyTerm(normText: string, candidates: string[]): boolean {
  const tokens = normText.split(/\s+/).filter((t) => t.length >= 3);
  for (const cand of candidates) {
    const normCand = basicNormalize(cand);
    if (normCand.includes(' ')) {
      if (normText.includes(normCand)) return true;
      const candWords = normCand.split(/\s+/);
      if (candWords.every((cw) => tokens.some((t) => fuzzyTokenMatches(t, cw)))) {
        return true;
      }
    } else {
      if (tokens.some((t) => fuzzyTokenMatches(t, normCand))) return true;
    }
  }
  return false;
}
