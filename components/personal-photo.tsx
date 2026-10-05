"use client";
/* eslint-disable @next/next/no-img-element -- Private photos are streamed from an authenticated endpoint. */
import { useRef, useState } from 'react';
import { Camera, Upload, Trash2, LoaderCircle } from 'lucide-react';
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel, AlertDialogAction } from '@/components/ui/alert-dialog';
import { preparePhoto } from '@/lib/prepare-photo';
import type { Entry } from '@/lib/polish';
import { toast } from 'sonner';

export type PhotoUpdate = {photoId:string|null;photoUrl:string|null};
export function PersonalPhoto({entry,busy,onBusyChange,onChange}:{entry:Entry;busy:boolean;onBusyChange:(value:boolean)=>void;onChange:(id:string,photo:PhotoUpdate)=>void}) {
  const input=useRef<HTMLInputElement>(null);
  const lock=useRef(false);
  const [working,setWorking]=useState<'upload'|'remove'|null>(null);
  const [error,setError]=useState('');
  const [removeOpen,setRemoveOpen]=useState(false);
  const [failedUrl,setFailedUrl]=useState<string|null>(null);
  const endpoint=`/api/photos?polishId=${encodeURIComponent(entry.polish.id)}&version=${encodeURIComponent(entry.photoId??'')}`;
  async function save(file:File|null) {
    if(lock.current||busy)return;
    lock.current=true;onBusyChange(true);setWorking(file?'upload':'remove');setError('');
    try {
      const body=file?await preparePhoto(file):undefined;
      const response=await fetch(endpoint,{method:file?'POST':'DELETE',...(body?{body,headers:{'Content-Type':body.type}}:{})});
      const data=await response.json() as PhotoUpdate & {error?:string};
      if(!response.ok)throw new Error(data.error??'Your photo could not be saved. Please try again.');
      onChange(entry.polish.id,{photoId:data.photoId,photoUrl:data.photoUrl});
      setFailedUrl(null);setRemoveOpen(false);
      toast.success(file?'Your photo is saved':'Your personal photo was removed');
    } catch(e) {setError(e instanceof Error?e.message:'Your photo could not be saved. Please try again.');}
    finally {lock.current=false;onBusyChange(false);setWorking(null);if(input.current)input.current.value='';}
  }
  return <section className="personal-photo" aria-labelledby="personal-photo-title">
    <div className="personal-photo-heading"><div><h3 id="personal-photo-title"><Camera size={18}/>On my nails</h3><p>See this shade on you, in your own light.</p></div><span className="photo-private">Only you</span></div>
    {entry.photoUrl?<div className="personal-photo-preview">{failedUrl===entry.photoUrl?<div className="personal-photo-empty" role="status"><Camera size={25}/><p>Your photo could not be loaded.</p><button type="button" className="text-button" onClick={()=>setFailedUrl(null)}>Try again</button></div>:<img src={entry.photoUrl} alt={'My nails wearing '+entry.polish.name} onError={()=>setFailedUrl(entry.photoUrl)}/>}</div>:<div className="personal-photo-empty"><Camera size={29} strokeWidth={1.4}/><p>Add a photo of your manicure.</p><span>It will appear on your collection card and in roulette.</span></div>}
    <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" aria-label="Choose a personal polish photo" className="sr-only" tabIndex={-1} disabled={busy} onChange={e=>{const file=e.target.files?.[0];if(file)void save(file);}}/>
    <div className="personal-photo-actions"><button type="button" className="button secondary" disabled={busy} onClick={()=>input.current?.click()}>{working==='upload'?<LoaderCircle className="animate-spin" size={16}/>:<Upload size={16}/>} {working==='upload'?'Uploading...':entry.photoUrl?'Replace photo':'Upload my photo'}</button>{entry.photoUrl&&<button type="button" className="text-button danger" disabled={busy} onClick={()=>setRemoveOpen(true)}><Trash2 size={15}/>Remove photo</button>}</div>
    {working&&<p className="photo-status" role="status">{working==='upload'?'Preparing and saving your photo...':'Removing your photo...'}</p>}
    {error&&<p className="photo-error" role="alert">{error}</p>}
    <p className="photo-help">JPEG, PNG, or WebP, up to 20 MB. {entry.polish.image?"Your brand photo stays available above.":"You can replace or remove your photo at any time."}</p>
    <AlertDialog open={removeOpen} onOpenChange={value=>{if(!working)setRemoveOpen(value);}}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Remove your personal photo?</AlertDialogTitle><AlertDialogDescription>The brand image, notes, and wear history will stay in your collection.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel disabled={!!working}>Keep photo</AlertDialogCancel><AlertDialogAction disabled={!!working} onClick={e=>{e.preventDefault();void save(null);}}>{working==='remove'?'Removing...':'Remove photo'}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </section>;
}

