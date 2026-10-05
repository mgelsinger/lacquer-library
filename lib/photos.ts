import { env } from 'cloudflare:workers';

export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export function photoStorage() {
  if (!env.BUCKET) throw new Error('Photo storage unavailable');
  return env.BUCKET;
}
export const photoObjectKey = (id:string) => `personal-photos/${id}`;
export const photoUrl = (polishId:string, photoId:string) => `/api/photos?polishId=${encodeURIComponent(polishId)}&version=${encodeURIComponent(photoId)}`;
export async function discardPhoto(id:string|null) {
  if (!id) return;
  try { await photoStorage().delete(photoObjectKey(id)); }
  catch (error) { console.error('Unlinked photo cleanup failed', {photoId:id,error}); }
}
export function imageType(bytes:Uint8Array):string|null {
  if (bytes.length >= 3 && bytes[0]===0xff && bytes[1]===0xd8 && bytes[2]===0xff) return 'image/jpeg';
  if (bytes.length >= 8 && [137,80,78,71,13,10,26,10].every((b,i)=>bytes[i]===b)) return 'image/png';
  if (bytes.length >= 12 && new TextDecoder().decode(bytes.subarray(0,4))==='RIFF' && new TextDecoder().decode(bytes.subarray(8,12))==='WEBP') return 'image/webp';
  return null;
}
