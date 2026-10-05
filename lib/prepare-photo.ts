export async function preparePhoto(file:File):Promise<Blob> {
  if(!['image/jpeg','image/png','image/webp'].includes(file.type))throw new Error('Choose a JPEG, PNG, or WebP photo. For an HEIC photo, export it as JPEG first.');
  if(file.size>20*1024*1024)throw new Error('Choose a photo smaller than 20 MB.');
  const url=URL.createObjectURL(file);
  try {
    const image=new Image();
    image.src=url;
    try{await image.decode();}catch{throw new Error('This photo could not be opened. Try a different JPEG, PNG, or WebP image.');}
    if(!image.naturalWidth||!image.naturalHeight)throw new Error('This photo has no visible image.');
    const scale=Math.min(1,1800/Math.max(image.naturalWidth,image.naturalHeight));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
    const ctx=canvas.getContext('2d');if(!ctx)throw new Error('Your browser could not prepare the photo. Try another browser.');
    ctx.fillStyle='#ffffff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
    // Re-encode the pixels to keep uploads compact and omit location and camera metadata.
    const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/jpeg',0.9));
    if(!blob||blob.size>5*1024*1024)throw new Error('This photo is too large to save. Try a smaller image.');
    return blob;
  } finally {URL.revokeObjectURL(url);}
}
