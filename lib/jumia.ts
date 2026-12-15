import crypto from 'node:crypto';

const PROJECT_ID = process.env.VITE_FIREBASE_PROJECT_ID || process.env.FIREBASE_PROJECT_ID || 'visbuy-3d76d';
const ADMINS = new Set(['visibyl.biz@gmail.com', 'talk2visibyl@gmail.com']);
const JUMIA_BOT_UA = 'VisbuyCatalogBot/1.0 (+https://visbuy.com; contact=mailto:visibyl.biz@gmail.com)';
const JUMIA_HEADERS = {
  'User-Agent': JUMIA_BOT_UA,
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-NG,en;q=0.9',
};
let certCache: { keys: Record<string,string>; expiresAt: number } | null = null;

function decode(segment: string) {
  const s = segment.replace(/-/g,'+').replace(/_/g,'/');
  return Buffer.from(s + '='.repeat((4-s.length%4)%4),'base64');
}
async function adminEmail(req: any): Promise<string> {
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i,'').trim();
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('Authentication required');
  const head = JSON.parse(decode(parts[0]).toString('utf8'));
  const claims = JSON.parse(decode(parts[1]).toString('utf8'));
  if (head.alg !== 'RS256' || !head.kid || claims.aud !== PROJECT_ID || claims.iss !== 'https://securetoken.google.com/'+PROJECT_ID || !claims.sub || !claims.exp || claims.exp < Math.floor(Date.now()/1000)) throw new Error('Invalid or expired Firebase session');
  if (!certCache || certCache.expiresAt < Date.now()) {
    const r = await fetch('https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com');
    if (!r.ok) throw new Error('Could not verify Firebase session');
    const cc = r.headers.get('cache-control') || '';
    const age = Number(cc.match(/max-age=(\d+)/)?.[1] || 3600);
    certCache = { keys: await r.json() as Record<string,string>, expiresAt: Date.now()+age*1000 };
  }
  const cert = certCache.keys[head.kid];
  if (!cert) throw new Error('Firebase signing certificate not found');
  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(parts[0]+'.'+parts[1]); verifier.end();
  if (!verifier.verify(cert, decode(parts[2]))) throw new Error('Invalid Firebase session signature');
  const email = String(claims.email || '').toLowerCase();
  if (!ADMINS.has(email)) throw new Error('Only a VISBUY super administrator can import products');
  return email;
}
function send(res:any,status:number,data:any){return res.status(status).json(data);}

function attr(tag:string,key:string){return tag.match(new RegExp('\\b'+key+'=["\']([^"\']*)["\']','i'))?.[1]?.replace(/&amp;/g,'&') || '';}
const categories=['phones-tablets','laptops','computers-tablets','cooking-appliances-gas-cookers','kitchen-utensils-gadgets','home-kitchen-dining','generators-portable-power','home-improvement-appliances','electronics','home-decor','home-theatre','televisions'];
export async function discover(req:any,res:any){
  if (req.method === 'GET' && req.query?.probe === '1') {
    try {
      const probeUrl = 'https://www.jumia.com.ng/televisions/';
      const probe = await fetch(probeUrl, { headers: JUMIA_HEADERS, redirect: 'error', signal: AbortSignal.timeout(20000) });
      const html = probe.ok ? await probe.text() : '';
      const links = [...html.matchAll(/<a\b[^>]*\bhref=["']([^"']+)["'][^>]*>/gi)].map(m => m[1]).filter(h => /\.html(?:[?#]|$)/i.test(h));
      return send(res, 200, { success: probe.ok, source: 'Jumia Nigeria public catalogue', status: probe.status, productLinksFound: links.length, botIdentity: JUMIA_BOT_UA, robotsPolicy: 'Identified crawler; under 200 requests/minute' });
    } catch (e: any) {
      return send(res, 502, { success: false, error: e.message || 'Jumia source probe failed' });
    }
  }
  if(req.method!=='POST') return send(res,405,{error:'Method not allowed'});
  try {
    await adminEmail(req);
    const ci=Math.max(0,Math.min(categories.length-1,Number(req.body?.categoryIndex)||0));
    const page=Math.max(1,Math.min(50,Number(req.body?.page)||1));
    const limit=Math.max(1,Math.min(25,Number(req.body?.limit)||25));
    const url='https://www.jumia.com.ng/'+categories[ci]+'/?page='+page;
    const r=await fetch(url,{headers:JUMIA_HEADERS,redirect:'follow',signal:AbortSignal.timeout(20000)});
    if(r.status===403||r.status===429)return send(res,502,{error:'Jumia refused the public catalogue request (HTTP '+r.status+'). Import stopped without bypassing the restriction.'});
    if(!r.ok)return send(res,502,{error:'Jumia category returned HTTP '+r.status});
    const finalCategoryUrl=new URL(r.url);
    if(!['jumia.com.ng','www.jumia.com.ng'].includes(finalCategoryUrl.hostname))return send(res,502,{error:'Jumia category redirected outside the approved Jumia Nigeria domain.'});
    const html=await r.text(), urls=new Set<string>();
    for(const m of html.matchAll(/<a\b[^>]*\bhref=["']([^"']+)["'][^>]*>/gi)){
      try{const u=new URL(m[1].replace(/&amp;/g,'&'),'https://www.jumia.com.ng');if(!['jumia.com.ng','www.jumia.com.ng'].includes(u.hostname)||!u.pathname.toLowerCase().endsWith('.html')||!/-[a-z0-9-]*\d{5,}\.html$/i.test(u.pathname))continue;u.search='';urls.add(u.toString());if(urls.size>=limit)break;}catch{}
    }
    const list=[...urls];
    // Rotate after every category page. The previous implementation exhausted
    // up to 50 pages of the first category (televisions) before moving on.
    // A page-by-page rotation gives phones, kitchen, audio and appliances equal
    // opportunities to enter the catalogue.
    const nextCi=(ci+1)%categories.length;
     const nextPage=nextCi===0?page+1:1;
     return send(res,200,{success:true,category:categories[ci],urls:list,nextCategoryIndex:nextCi,nextPage,done:nextPage>50});
  }catch(e:any){return send(res,e.message?.includes('Authentication')||e.message?.includes('Firebase')||e.message?.includes('administrator')?401:502,{error:e.message||'Catalogue discovery failed'});}
}
function flatten(v:any):any[]{return Array.isArray(v)?v.flatMap(flatten):v&&typeof v==='object'?[v,...Object.values(v).flatMap(flatten)]:[];}
function meta(html:string,key:string){const tag=[...html.matchAll(/<meta\b[^>]*>/gi)].map(x=>x[0]).find(t=>new RegExp('(property|name)=["\']'+key+'["\']','i').test(t));return tag?.match(/\bcontent=["\']([^"\']+)["\']/i)?.[1]?.replace(/&amp;/g,'&').replace(/&quot;/g,'"')||'';}
export async function importOne(req:any,res:any){
 if(req.method!=='POST')return send(res,405,{error:'Method not allowed'});
 try{
  await adminEmail(req);
  const token=String(req.headers.authorization||'').replace(/^Bearer\s+/i,'').trim();
  const raw=String(req.body?.url||'');let u:URL;try{u=new URL(raw)}catch{return send(res,400,{error:'Enter a valid Jumia Nigeria product URL'})}
  if(u.protocol!=='https:'||!['jumia.com.ng','www.jumia.com.ng'].includes(u.hostname))return send(res,400,{error:'Only public Jumia Nigeria product URLs are supported'});
  u.search=''; u.hash='';
  const stableId='jumia-'+crypto.createHash('sha1').update(u.toString()).digest('hex').slice(0,14);
  const existingResponse=await fetch('https://firestore.googleapis.com/v1/projects/'+PROJECT_ID+'/databases/(default)/documents/products/'+stableId,{headers:{Authorization:'Bearer '+token}});
  if(existingResponse.status===200)return send(res,200,{success:true,existing:true,productId:stableId});
  if(existingResponse.status!==404)return send(res,502,{error:'Could not safely check existing products in Firestore (HTTP '+existingResponse.status+'). No product was imported.'});
  const page=await fetch(u.toString(),{headers:JUMIA_HEADERS,redirect:'error',signal:AbortSignal.timeout(20000)});
  if(!page.ok)return send(res,502,{error:'Jumia product page returned HTTP '+page.status});
  const finalUrl=new URL(page.url);if(!['jumia.com.ng','www.jumia.com.ng'].includes(finalUrl.hostname))return send(res,400,{error:'Unsupported supplier redirect'});
  const html=await page.text();let p:any=null;
  for(const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)){try{p=flatten(JSON.parse(m[1].replace(/&quot;/g,'"'))).find(x=>x['@type']==='Product'||(Array.isArray(x['@type'])&&x['@type'].includes('Product')));if(p)break}catch{}}
  const name=String(p?.name||meta(html,'og:title')).trim(),description=String(p?.description||meta(html,'og:description')||name).trim();
  const offer=Array.isArray(p?.offers)?p.offers[0]:p?.offers, availability=String(offer?.availability||'').toLowerCase();
  if(availability&&!availability.endsWith('instock'))return send(res,422,{error:'This product is not listed as in stock'});
  const price=Number(String(offer?.price||offer?.lowPrice||html.match(/"price"\s*:\s*"?([0-9,.]+)"?/)?.[1]||'').replace(/,/g,''));
  const categoryText=String(p?.category||'').toLowerCase(), titleText=name.toLowerCase();
  if(/food|grocery|rice|beans|noodles|beverage|snack|meat|fish|vegetable|fruit/.test(categoryText+' '+titleText))return send(res,422,{error:'Groceries and food products are excluded'});
  if(!/tv|television|home theatre|soundbar|speaker|audio|phone|iphone|tablet|laptop|computer|fridge|refrigerator|freezer|air conditioner|microwave|blender|kettle|cooker|toaster|washing machine|generator|inverter|power station|fan|iron|vacuum|water dispenser|kitchen|cookware|electronics|camera|router|monitor|printer|accessor|headphone|earbud|smart watch|lighting|furniture/.test(categoryText+' '+titleText))return send(res,422,{error:'Product is outside the VISBUY electronics and appliances catalogue'});
  const rawImgs=Array.isArray(p?.image)?p.image:[p?.image||meta(html,'og:image')];
  const candidates=[...rawImgs.flatMap((x:any)=>typeof x==='string'?[x]:x&&typeof x==='object'?[x.contentUrl,x.url,x.thumbnailUrl].flat().filter(Boolean):[]),meta(html,'og:image')];
  const gallery=[...new Set(candidates.filter((x:any)=>typeof x==='string'&&x.startsWith('https://')&&/jumia\.is/i.test(x)))].slice(0,3);
  if(!name||!price||!gallery.length)return send(res,422,{error:'Public product page did not expose a usable title, price and gallery image'});
  const {R2_ACCOUNT_ID,R2_BUCKET_NAME,R2_ACCESS_KEY_ID,R2_SECRET_ACCESS_KEY,R2_PUBLIC_URL,R2_ENDPOINT}=process.env;
  if(!R2_ACCOUNT_ID||!R2_BUCKET_NAME||!R2_ACCESS_KEY_ID||!R2_SECRET_ACCESS_KEY||!R2_PUBLIC_URL)return send(res,503,{error:'Cloudflare R2 is not configured'});
  const { S3Client, PutObjectCommand } = await import('@aws-sdk/client-s3');
  const s3=new S3Client({region:'auto',endpoint:R2_ENDPOINT||'https://'+R2_ACCOUNT_ID+'.r2.cloudflarestorage.com',credentials:{accessKeyId:R2_ACCESS_KEY_ID,secretAccessKey:R2_SECRET_ACCESS_KEY}});
  const stored=(await Promise.all(gallery.map(async(src:string)=>{try{const r=await fetch(src,{headers:{'User-Agent':JUMIA_BOT_UA,'Accept':'image/avif,image/webp,image/png,image/jpeg,*/*'},signal:AbortSignal.timeout(10000)});const host=new URL(r.url).hostname,type=(r.headers.get('content-type')||'').split(';')[0].toLowerCase();if(!r.ok||!host.endsWith('jumia.is')||!['image/jpeg','image/png','image/webp','image/avif'].includes(type))return null;const bytes=Buffer.from(await r.arrayBuffer());if(!bytes.length||bytes.length>8*1024*1024)return null;const ext=type.split('/')[1],key='catalog/jumia-'+crypto.createHash('sha1').update(src).digest('hex')+'.'+ext;await s3.send(new PutObjectCommand({Bucket:R2_BUCKET_NAME,Key:key,Body:bytes,ContentType:type}));return R2_PUBLIC_URL.replace(/\/+$/,'')+'/'+key}catch{return null}}))).filter(Boolean) as string[];
  if(!stored.length)return send(res,502,{error:'Could not copy any supplier images to Cloudflare R2'});
  const classificationText=categoryText+' '+titleText;let category='Electronics & Audio';if(/phone|iphone|mobile|tablet/.test(classificationText))category='Phones & Tablets';else if(/laptop|computer|notebook/.test(classificationText))category='Computers & Laptops';else if(/fridge|refrigerator|freezer|washing machine|microwave|blender|air conditioner|kitchen|cooker|gas stove|oven|kettle|toaster|generator|inverter|power station|fan|iron|vacuum|water dispenser/.test(classificationText))category='Home Appliances';else if(/television|smart tv|tv\b/.test(classificationText))category='Televisions';else if(/camera|router|monitor|printer|accessor|headphone|earbud|smart watch/.test(classificationText))category='Accessories & Gadgets';
  const interpolateMarkup = (value:number, lowerPrice:number, upperPrice:number, lowerMarkup:number, upperMarkup:number) =>
    Math.round(lowerMarkup + ((value - lowerPrice) / (upperPrice - lowerPrice)) * (upperMarkup - lowerMarkup));
  const markup=price<50000?6000:price<=100000?8000:price<=200000?30000:price<=300000?40000:price<500000?interpolateMarkup(price,300001,499999,50000,55000):price<=800000?100000:price<=1500000?150000:200000;
  const selling=price+markup,brand=String(p?.brand?.name||p?.brand||name.split(' ')[0]).trim();
  const product={id:stableId,name,brand,category,basePriceUSD:Number((selling/1520).toFixed(2)),rating:Number(p?.aggregateRating?.ratingValue||0),ratingCount:Number(p?.aggregateRating?.reviewCount||0),stockCount:1,images:stored,description,specifications:{Source:'Jumia Nigeria',SourceUrl:finalUrl.toString(),ImportedAt:new Date().toISOString(),OriginalPriceNGN:String(price),MarkupNGN:String(markup),SellingPriceNGN:String(selling),SourceAvailability:availability||'InStock',StockCountIsPlaceholder:'true'},paymentOptions:{payNow:true,bnpl:false,saveToBuy:true,osusu:true},saveToBuyMinDepositPercent:0,isFeatured:false,isPopular:false};
  return send(res,200,{success:true,product,sourcePriceNgn:price,markupNgn:markup,sellingPriceNgn:selling,sourceUrl:finalUrl.toString()});
 }catch(e:any){return send(res,502,{error:e.message||'Jumia product import failed'});}
}