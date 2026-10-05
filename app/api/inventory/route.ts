import { z } from 'zod';
import { database } from '@/lib/database';
import { BRANDS } from '@/lib/polish';
import { discardPhoto, photoUrl } from '@/lib/photos';

const brandIds=BRANDS.map(b=>b.id);
const https=z.string().max(2500).url().refine(v=>v.startsWith('https://')).optional();
const polishSchema=z.object({id:z.string().min(1).max(220),brand:z.string().min(1).max(80),brandId:z.string().refine(v=>brandIds.includes(v)),name:z.string().trim().min(1).max(200),url:https,image:https,description:z.string().max(20000).default(''),tags:z.array(z.string().max(200)).max(200).default([]),available:z.boolean().optional(),finish:z.string().max(60).optional(),colorFamily:z.string().max(60).optional(),custom:z.boolean().optional()});
const date=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v=>!Number.isNaN(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v,'Invalid date');
const actionSchema=z.discriminatedUnion('action',[
 z.object({action:z.literal('add'),polish:polishSchema,notes:z.string().max(3000).optional()}),
 z.object({action:z.literal('update'),revision:z.number().int().min(0),id:z.string().min(1).max(220),notes:z.string().max(3000),wearCount:z.number().int().min(0).max(100000),lastWorn:date.nullable()}),
 z.object({action:z.literal('wear'),id:z.string().min(1).max(220),date}),
 z.object({action:z.literal('remove'),id:z.string().min(1).max(220)})
]);
function json(body:unknown,status=200){return Response.json(body,{status,headers:{'Cache-Control':'no-store'}});}
function owner(request:Request){return request.headers.get('oai-authenticated-user-id');}
async function entries(user:string){const {results}=await database().prepare('SELECT polish_id, polish_json, photo_key, notes, wear_count, last_worn, added_at, revision FROM inventory WHERE owner_id = ? ORDER BY added_at DESC, polish_id').bind(user).all<{polish_id:string;polish_json:string;photo_key:string|null;revision:number;notes:string;wear_count:number;last_worn:string|null;added_at:string}>();return results.map(r=>({revision:r.revision,polish:JSON.parse(r.polish_json),photoId:r.photo_key,photoUrl:r.photo_key?photoUrl(r.polish_id,r.photo_key):null,notes:r.notes,wearCount:r.wear_count,lastWorn:r.last_worn,addedAt:r.added_at}));}
export async function GET(request:Request){const user=owner(request);if(!user)return json({error:'Sign in to save and view your collection.'},401);try{return json({entries:await entries(user)});}catch(e){console.error('Inventory read failed',e);return json({error:'Your collection is temporarily unavailable. Please try again.'},503);}}
export async function POST(request:Request){const user=owner(request);if(!user)return json({error:'Sign in to save your collection.'},401);if(request.headers.get('sec-fetch-site')==='cross-site'||(request.headers.get('origin')&&request.headers.get('origin')!==new URL(request.url).origin))return json({error:'Request origin not allowed.'},403);
 try {if(Number(request.headers.get('content-length')||0)>50000)return json({error:'This entry is too large.'},413);const raw=await request.text();if(raw.length>50000)return json({error:'This entry is too large.'},413);let body;try{body=JSON.parse(raw);}catch{return json({error:'Invalid request.'},400);}const parsed=actionSchema.safeParse(body);if(!parsed.success)return json({error:'Please check the polish details, notes, count, and date.'},400);const a=parsed.data;const db=database();
 if(a.action==='add'){await db.prepare('INSERT INTO inventory (owner_id, polish_id, polish_json, notes, wear_count, last_worn, added_at) VALUES (?, ?, ?, ?, 0, NULL, ?) ON CONFLICT(owner_id, polish_id) DO NOTHING').bind(user,a.polish.id,JSON.stringify({...a.polish,brand:BRANDS.find(b=>b.id===a.polish.brandId)!.name}),a.notes??'',new Date().toISOString()).run();}
 else if(a.action==='remove'){const deleted=await db.prepare('DELETE FROM inventory WHERE owner_id = ? AND polish_id = ? RETURNING photo_key').bind(user,a.id).first<{photo_key:string|null}>();if(!deleted)return json({error:'This polish is no longer in your collection. Refresh and try again.'},404);await discardPhoto(deleted.photo_key);}
 else {let statement;if(a.action==='update')statement=db.prepare('UPDATE inventory SET notes = ?, wear_count = ?, last_worn = ?, revision = revision + 1 WHERE owner_id = ? AND polish_id = ? AND revision = ?').bind(a.notes,a.wearCount,a.wearCount===0?null:a.lastWorn,user,a.id,a.revision);
 else if(a.action==='wear')statement=db.prepare('UPDATE inventory SET revision = revision + 1, wear_count = wear_count + 1, last_worn = CASE WHEN last_worn IS NULL OR last_worn < ? THEN ? ELSE last_worn END WHERE owner_id = ? AND polish_id = ?').bind(a.date,a.date,user,a.id);
 else return json({error:'Unsupported action.'},400);
 const result=await statement.run();if(!result.meta.changes)return json({error:a.action==='update'?'This polish changed in another tab. Copy your notes, refresh, and reopen it before saving.':'This polish is no longer in your collection. Refresh and try again.'},a.action==='update'?409:404);}
 return json({entries:await entries(user)});
 }catch(e){console.error('Inventory save failed',e);return json({error:'Your changes could not be saved. Please try again.'},503);}}

