// Hitung rasio kontras WCAG untuk pasangan warna token.
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lum = (rgb) =>
  rgb
    .map((v) => v / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
const ratio = (a, b) => {
  const [l1, l2] = [lum(hex(a)), lum(hex(b))].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
};

const pairs = [
  ['ink on paper', '#1B1B1F', '#F6F1E7'],
  ['slateink on paper', '#5B5B66', '#F6F1E7'],
  ['slateink on white', '#5B5B66', '#FFFFFF'],
  ['maroon on paper', '#8B1426', '#F6F1E7'],
  ['white on maroon', '#FFFFFF', '#8B1426'],
  ['paper on maroon', '#F6F1E7', '#8B1426'],
  ['danger on white', '#B42318', '#FFFFFF'],
  ['ok on white', '#1E6B45', '#FFFFFF'],
  ['paper on navy', '#F6F1E7', '#1F2A44'],
  ['paper/70 on navy (approx #B7AE9F)', '#B7AE9F', '#1F2A44'],
  ['ink on kraft', '#1B1B1F', '#D9C3A3'],
  ['paper on ink', '#F6F1E7', '#1B1B1F'],
];

let fail = 0;
for (const [name, a, b] of pairs) {
  const r = ratio(a, b);
  const size = ['slateink on paper', 'maroon on paper'].includes(name) ? ' (teks kecil: >=4.5)' : '';
  const ok = r >= 4.5;
  if (!ok) fail++;
  console.log(`${ok ? '[LULUS]' : '[GAGAL]'} ${name}: ${r.toFixed(2)}:1${size}`);
}
process.exit(fail ? 1 : 0);
