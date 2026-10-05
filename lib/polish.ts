export type Polish = { id:string; brand:string; brandId:string; name:string; url?:string; image?:string; description:string; tags:string[]; available?:boolean; finish?:string; colorFamily?:string; custom?:boolean };
export type Brand = {id:string;name:string;url:string;catalogUrl:string;status:string;count:number;message:string;fetchedAt?:string;stale?:boolean};
export type Catalog = {generatedAt:string;brands:Brand[];products:Polish[]};
export type Entry = {revision:number;polish:Polish;photoId:string|null;photoUrl:string|null;notes:string;wearCount:number;lastWorn:string|null;addedAt:string};
export const BRANDS = [{id:'mooncat',name:'Mooncat'},{id:'glitch-lacquer',name:'Glitch Lacquer'},{id:'lynb-designs',name:'LynB Designs'},{id:'cracked-polish',name:'Cracked Polish'},{id:'cirque-colors',name:'Cirque Colors'},{id:'ilnp',name:'ILNP'},{id:'bkl',name:"Bee's Knees Lacquer"},{id:'haunted-polish',name:'Haunted Polish'}];
export const FINISHES = ['creme','shimmer','holographic','magnetic','multichrome','glitter','flakie','jelly','thermal','matte','topper'];
export const COLORS = ['pink','red','orange','yellow','green','blue','purple','brown','black','white','gray','silver','gold','nude'];
export const label = (s:string) => s ? s.charAt(0).toUpperCase()+s.slice(1) : '';
export function matches(p:Polish,q:string) {return q.toLowerCase().trim().split(/\s+/).every(term=>[p.name,p.brand,p.brandId,p.finish,p.colorFamily,p.description,...p.tags,p.brandId==='bkl'?'bees knees bkl':''].join(' ').toLowerCase().includes(term));}
export function pickRandom<T>(items:T[]):T|undefined {if(!items.length)return;const range=4294967296;const max=range-(range%items.length);let n;do{n=crypto.getRandomValues(new Uint32Array(1))[0];}while(n>=max);return items[n%items.length];}

