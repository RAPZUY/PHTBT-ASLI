// Emoji picker + manipulasi stiker. Posisi dalam persen (0-100) relatif strip.
import { MAX_STICKERS, clampSticker } from './state.js';

export const EMOJI_TABS = [
  {
    id: 'lucu',
    name: 'Lucu',
    items: ['😀', '😎', '🤪', '😻', '🙃', '🤩', '😴', '🐣', '👀', '🫠', '🤠', '👻'],
  },
  {
    id: 'cinta',
    name: 'Cinta',
    items: ['❤️', '💖', '💕', '💘', '😍', '🥰', '💋', '🌹', '💐', '💞', '😘', '🫶'],
  },
  {
    id: 'pesta',
    name: 'Pesta',
    items: ['🎉', '🎊', '🎈', '✨', '⭐', '🪩', '🎂', '🍰', '🥳', '🎁', '🕺', '💃'],
  },
  {
    id: 'alam',
    name: 'Alam',
    items: ['🌿', '🍀', '🌻', '🌸', '🌈', '☀️', '🌙', '🌊', '🍂', '🌵', '🦋', '🐚'],
  },
];

export const DEFAULT_SIZE = 96;
const MIN_SIZE = 40;
const MAX_SIZE = 300;

let uid = 0;

export function createSticker(emoji, tpl) {
  const s = {
    id: `s${++uid}`,
    emoji,
    x: 50,
    y: 50,
    size: DEFAULT_SIZE,
    rot: 0,
  };
  if (tpl) clampSticker(s, tpl);
  return s;
}

export function canAdd(stickers) {
  return stickers.length < MAX_STICKERS;
}

export function resize(sticker, delta, tpl) {
  sticker.size = Math.min(MAX_SIZE, Math.max(MIN_SIZE, sticker.size + delta));
  if (tpl) clampSticker(sticker, tpl);
}

export function move(sticker, dxPct, dyPct, tpl) {
  sticker.x += dxPct;
  sticker.y += dyPct;
  clampSticker(sticker, tpl);
}

export function rotate(sticker, deg) {
  sticker.rot = ((sticker.rot + deg) % 360 + 360) % 360;
}
