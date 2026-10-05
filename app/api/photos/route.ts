import { database } from '@/lib/database';
import { MAX_PHOTO_BYTES, discardPhoto, imageType, photoObjectKey, photoStorage, photoUrl } from '@/lib/photos';

type PhotoRow = {photo_key:string|null;added_at:string};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const headers = {'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
const json=(body:unknown,status=200)=>Response.json(body,{status,headers});
function identity(request:Request) {
  const owner=request.headers.get('oai-authenticated-user-id');
  const url=new URL(request.url);
  const polishId=url.searchParams.get('polishId');
  const version=url.searchParams.get('version')??'';
  return {owner,polishId,version};
}
function crossSite(request:Request) {
  const origin=request.headers.get('origin');
  return request.headers.get('sec-fetch-site')==='cross-site'||(origin&&origin!==new URL(request.url).origin);
}
async function row(owner:string,polishId:string) {
  return database().prepare('SELECT photo_key, added_at FROM inventory WHERE owner_id = ? AND polish_id = ?').bind(owner,polishId).first<PhotoRow>();
}
async function limitedBody(request:Request) {
  if (!request.body) return new Uint8Array();
  const reader=request.body.getReader();
  const parts:Uint8Array[]=[];let length=0;
  try {
    while(true) {const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>MAX_PHOTO_BYTES){await reader.cancel();return null;}parts.push(value);}
  } finally {reader.releaseLock();}
  const bytes=new Uint8Array(length);let offset=0;for(const part of parts){bytes.set(part,offset);offset+=part.byteLength;}return bytes;
}
export async function GET(request:Request) {
  const {owner,polishId,version}=identity(request);
  if(!owner)return json({error:'Sign in to view your photos.'},401);
  if(!polishId||polishId.length>220||!uuid.test(version))return json({error:'Photo not found.'},404);
  try {
    const entry=await row(owner,polishId);
    if(!entry?.photo_key||entry.photo_key!==version)return json({error:'Photo not found.'},404);
    const object=await photoStorage().get(photoObjectKey(entry.photo_key));
    if(!object)return json({error:'Photo not found.'},404);
    return new Response(object.body,{headers:{...headers,'Content-Type':object.httpMetadata?.contentType??'image/jpeg','Content-Length':String(object.size),'Content-Security-Policy':"default-src 'none'; sandbox"}});
  } catch(error){console.error('Photo read failed',error);return json({error:'Your photo is temporarily unavailable.'},503);}
}
export async function POST(request:Request) {
  const {owner,polishId,version}=identity(request);
  if(!owner)return json({error:'Sign in to save your photos.'},401);
  if(crossSite(request))return json({error:'Request origin not allowed.'},403);
  if(!polishId||polishId.length>220||(version&&!uuid.test(version)))return json({error:'Invalid polish or photo.'},400);
  const declaredType=request.headers.get('content-type')?.split(';')[0];
  if(!['image/jpeg','image/png','image/webp'].includes(declaredType??''))return json({error:'Choose a JPEG, PNG, or WebP image.'},415);
  if(Number(request.headers.get('content-length')??0)>MAX_PHOTO_BYTES)return json({error:'Choose an image smaller than 5 MB.'},413);
  let newId:string|null=null;let committed=false;
  try {
    const entry=await row(owner,polishId);
    if(!entry)return json({error:'Add this polish to your collection before uploading a photo.'},404);
    if((entry.photo_key??'')!==version)return json({error:'This photo changed in another tab. Copy any unsaved notes, refresh the page, and try again.'},409);
    const bytes=await limitedBody(request);
    if(!bytes)return json({error:'Choose an image smaller than 5 MB.'},413);
    const type=imageType(bytes);
    if(!type||type!==declaredType)return json({error:'This file is not a supported photo. Choose a JPEG, PNG, or WebP image.'},415);
    newId=crypto.randomUUID();
    await photoStorage().put(photoObjectKey(newId),bytes,{httpMetadata:{contentType:type,cacheControl:'private, no-store'}});
    const saved=await database().prepare('UPDATE inventory SET photo_key = ? WHERE owner_id = ? AND polish_id = ? AND photo_key IS ? AND added_at = ?').bind(newId,owner,polishId,entry.photo_key,entry.added_at).run();
    if(!saved.meta.changes){await discardPhoto(newId);return json({error:'This polish changed while the photo was uploading. Copy any unsaved notes, refresh the page, and try again.'},409);}
    committed=true;
    await discardPhoto(entry.photo_key);
    return json({photoId:newId,photoUrl:photoUrl(polishId,newId)});
  } catch(error){if(newId&&!committed)await discardPhoto(newId);console.error('Photo upload failed',error);return json({error:'Your photo could not be saved. Your previous photo is unchanged. Please try again.'},503);}
}
export async function DELETE(request:Request) {
  const {owner,polishId,version}=identity(request);
  if(!owner)return json({error:'Sign in to manage your photos.'},401);
  if(crossSite(request))return json({error:'Request origin not allowed.'},403);
  if(!polishId||polishId.length>220||!uuid.test(version))return json({error:'Invalid photo.'},400);
  try {
    const deleted=await database().prepare('UPDATE inventory SET photo_key = NULL WHERE owner_id = ? AND polish_id = ? AND photo_key = ?').bind(owner,polishId,version).run();
    if(!deleted.meta.changes)return json({error:'This photo changed in another tab. Copy any unsaved notes, refresh the page, and try again.'},409);
    await discardPhoto(version);
    return json({photoId:null,photoUrl:null});
  } catch(error){console.error('Photo removal failed',error);return json({error:'Your photo could not be removed. Please try again.'},503);}
}

