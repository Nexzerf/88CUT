import type { StickerAnimation } from '@/types/timeline';
import { segmentThaiWords } from './thai-text';

export interface StickerPreset {
  id: string;
  kind: 'emoji' | 'badge';
  content: string;
  label: string;
  color?: string;
  defaultAnimation: StickerAnimation;
  keywords: string[];
}

export const EMOJI_STICKER_PRESETS: StickerPreset[] = [
  { id: 'em-fire', kind: 'emoji', content: '🔥', label: 'Fire', defaultAnimation: 'pop-bounce', keywords: ['สุดยอด', 'เจ๋ง', 'ปัง', 'เด็ด', 'ฮอต', 'ดีมาก', 'fire', 'hot'] },
  { id: 'em-grad', kind: 'emoji', content: '🎓', label: 'Campus', defaultAnimation: 'pop-bounce', keywords: ['เรียน', 'คณะ', 'มช', 'camt', 'มหาลัย', 'นักศึกษา', 'พอร์ต', 'สมัคร', 'tcas', 'สาขา'] },
  { id: 'em-bulb', kind: 'emoji', content: '💡', label: 'Idea / Tip', defaultAnimation: 'wiggle', keywords: ['ทริค', 'เคล็ดลับ', 'แนะนำ', 'เทคนิค', 'ไอเดีย', 'วิธี', 'tip', 'how'] },
  { id: 'em-bolt', kind: 'emoji', content: '⚡', label: 'Fast', defaultAnimation: 'stamp', keywords: ['เร็ว', 'ไว', 'ทันใจ', 'ทันที', 'ด่วน', 'fast', 'quick'] },
  { id: 'em-sparkle', kind: 'emoji', content: '✨', label: 'Sparkle', defaultAnimation: 'float', keywords: ['ฟรี', 'สวย', 'ใหม่', 'พิเศษ', 'คุ้ม', 'ดี', 'free', 'new'] },
  { id: 'em-hundred', kind: 'emoji', content: '💯', label: '100%', defaultAnimation: 'stamp', keywords: ['เต็ม', 'ชัวร์', 'จริง', 'แน่นอน', 'ร้อย', '100'] },
  { id: 'em-rocket', kind: 'emoji', content: '🚀', label: 'Boost', defaultAnimation: 'pop-bounce', keywords: ['อัป', 'พุ่ง', 'เริ่ม', 'ลุย', 'เติบโต', 'อนาคต', 'โปรเจกต์'] },
  { id: 'em-target', kind: 'emoji', content: '🎯', label: 'Target', defaultAnimation: 'pop-bounce', keywords: ['เป้าหมาย', 'ตรงจุด', 'โฟกัส', 'สำคัญ', 'หลัก', 'สรุป'] },
  { id: 'em-mindblown', kind: 'emoji', content: '🤯', label: 'Wow', defaultAnimation: 'wiggle', keywords: ['ว้าว', 'อึ้ง', 'ตกใจ', 'จริงดิ', 'เหลือเชื่อ', 'wow'] },
  { id: 'em-eyes', kind: 'emoji', content: '👀', label: 'Look', defaultAnimation: 'wiggle', keywords: ['ดู', 'สังเกต', 'ระวัง', 'เช็ก', 'ห้ามพลาด', 'look'] },
  { id: 'em-check', kind: 'emoji', content: '✅', label: 'Done', defaultAnimation: 'pop-bounce', keywords: ['ผ่าน', 'ครบ', 'เสร็จ', 'พร้อม', 'ถูกต้อง', 'ได้'] },
  { id: 'em-pin', kind: 'emoji', content: '📌', label: 'Pin', defaultAnimation: 'stamp', keywords: ['จด', 'เซฟ', 'ปักหมุด', 'เก็บไว้', 'ข้อควรจำ'] },
  { id: 'em-clapper', kind: 'emoji', content: '🎬', label: 'Video', defaultAnimation: 'pop-bounce', keywords: ['คลิป', 'วิดีโอ', 'ถ่าย', 'ตัดต่อ', 'คอนเทนต์'] },
  { id: 'em-heart', kind: 'emoji', content: '❤️', label: 'Love', defaultAnimation: 'float', keywords: ['รัก', 'ชอบ', 'ประทับใจ', 'น่ารัก', 'หัวใจ'] },
  { id: 'em-clap', kind: 'emoji', content: '👏', label: 'Clap', defaultAnimation: 'wiggle', keywords: ['เก่ง', 'ยินดี', 'ปรบมือ', 'สำเร็จ', 'รางวัล'] },
  { id: 'em-megaphone', kind: 'emoji', content: '📣', label: 'Announce', defaultAnimation: 'wiggle', keywords: ['ประกาศ', 'ข่าว', 'เปิดรับ', 'กิจกรรม', 'งาน'] },
  { id: 'em-star', kind: 'emoji', content: '⭐', label: 'Star', defaultAnimation: 'spin-in', keywords: ['ดาว', 'ท็อป', 'อันดับ', 'เด่น', 'รีวิว'] },
  { id: 'em-laptop', kind: 'emoji', content: '💻', label: 'Tech', defaultAnimation: 'pop-bounce', keywords: ['โค้ด', 'คอม', 'เอไอ', 'ai', 'เว็บ', 'ซอฟต์แวร์', 'เกม', 'ดิจิทัล'] },
  { id: 'em-camera', kind: 'emoji', content: '📸', label: 'Photo', defaultAnimation: 'pop-bounce', keywords: ['ภาพ', 'รูป', 'กล้อง', 'มุม', 'ถ่ายรูป'] },
  { id: 'em-music', kind: 'emoji', content: '🎵', label: 'Music', defaultAnimation: 'float', keywords: ['เพลง', 'เสียง', 'จังหวะ', 'บีท'] },
  { id: 'em-money', kind: 'emoji', content: '💰', label: 'Value', defaultAnimation: 'pop-bounce', keywords: ['ทุน', 'เงิน', 'ราคา', 'ประหยัด', 'บาท'] },
  { id: 'em-clock', kind: 'emoji', content: '⏰', label: 'Time', defaultAnimation: 'wiggle', keywords: ['เวลา', 'นาที', 'วัน', 'รีบ', 'ใกล้หมด'] },
  { id: 'em-party', kind: 'emoji', content: '🎉', label: 'Party', defaultAnimation: 'pop-bounce', keywords: ['ฉลอง', 'สนุก', 'มันส์', 'กิจกรรม', 'เฟรชชี่'] },
  { id: 'em-point', kind: 'emoji', content: '👇', label: 'Below', defaultAnimation: 'float', keywords: ['ข้างล่าง', 'ลิงก์', 'คอมเมนต์', 'กด'] },
];

export const BADGE_STICKER_PRESETS: StickerPreset[] = [
  { id: 'bd-camt', kind: 'badge', content: 'CAMT CMU', label: 'CAMT CMU', color: '#EA580C', defaultAnimation: 'pop-bounce', keywords: ['camt', 'มช', 'คณะ'] },
  { id: 'bd-mustwatch', kind: 'badge', content: 'ห้ามพลาด!', label: 'ห้ามพลาด!', color: '#DC2626', defaultAnimation: 'stamp', keywords: ['ห้ามพลาด', 'สำคัญ'] },
  { id: 'bd-protip', kind: 'badge', content: 'PRO TIP', label: 'PRO TIP', color: '#6D28D9', defaultAnimation: 'pop-bounce', keywords: ['ทริค', 'เคล็ดลับ', 'เทคนิค'] },
  { id: 'bd-toppick', kind: 'badge', content: 'TOP PICK', label: 'TOP PICK', color: '#0A84FF', defaultAnimation: 'pop-bounce', keywords: ['แนะนำ', 'อันดับ', 'เด็ด'] },
  { id: 'bd-free', kind: 'badge', content: 'FREE 100%', label: 'FREE 100%', color: '#16A34A', defaultAnimation: 'stamp', keywords: ['ฟรี', 'ไม่เสียเงิน'] },
  { id: 'bd-new', kind: 'badge', content: 'NEW!', label: 'NEW!', color: '#EA580C', defaultAnimation: 'wiggle', keywords: ['ใหม่', 'อัปเดต'] },
  { id: 'bd-important', kind: 'badge', content: 'สำคัญมาก', label: 'สำคัญมาก', color: '#D97706', defaultAnimation: 'stamp', keywords: ['จำไว้', 'ระวัง', 'จำเป็น'] },
  { id: 'bd-save', kind: 'badge', content: 'SAVE ไว้เลย', label: 'SAVE ไว้เลย', color: '#2563EB', defaultAnimation: 'pop-bounce', keywords: ['เซฟ', 'เก็บไว้', 'แชร์'] },
];

export const ALL_STICKER_PRESETS: StickerPreset[] = [
  ...EMOJI_STICKER_PRESETS,
  ...BADGE_STICKER_PRESETS,
];

/**
 * Returns a sticker only when the sentence really mentions its subject. Two- and
 * three-letter keywords ("ดี", "ได้", "วัน") match almost every Thai sentence, so they
 * have to appear as a word of their own.
 */
export function findStickerForText(text: string): StickerPreset | null {
  const lower = text.toLowerCase();
  const words = new Set(segmentThaiWords(lower).map((w) => w.trim()));
  for (const preset of ALL_STICKER_PRESETS) {
    if (preset.keywords.some((kw) => (kw.length >= 5 ? lower.includes(kw) : kw.length >= 3 && words.has(kw)))) {
      return preset;
    }
  }
  return null;
}
