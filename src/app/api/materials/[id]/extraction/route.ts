import { withWorkspace } from '@/lib/workspace-scope';
import { requirePrivateAccess } from '@/lib/private-access';
import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { checkOrigin, errorResponse } from '@/lib/server';
import { extractMaterial, isExtracting, readExtraction } from '@/lib/extraction';
import { oxrAvailable } from '@/lib/oxr-extraction';
export const runtime='nodejs';
export const maxDuration=120;
async function handleGET(_request:Request,{params}:{params:Promise<{id:string}>}){
  const denied = await requirePrivateAccess(_request); if (denied) return denied;
  try{
    const {id}=await params;
    const material=await db.material.findUnique({where:{id}});
    if(!material)return NextResponse.json({error:'资料不存在。'},{status:404});
    return NextResponse.json({result:await readExtraction(id),running:isExtracting(id),oxrAvailable:oxrAvailable(material.mime)},{headers:{'Cache-Control':'no-store'}});
  }catch(error){return errorResponse(error);}
}
async function handlePOST(request:Request,{params}:{params:Promise<{id:string}>}){
  const denied = await requirePrivateAccess(request); if (denied) return denied;
  try{
    checkOrigin(request);
    const body=await request.text();
    const options=body?JSON.parse(body):{};
    if(options.continue!==undefined&&typeof options.continue!=='boolean')throw new Error('继续处理参数无效。');
    if(options.reuse!==undefined&&typeof options.reuse!=='boolean')throw new Error('识别参数无效。');
    if(options.provider!==undefined&&options.provider!=='oxr')throw new Error('识别方式无效。');
    const {id}=await params;
    const material=await db.material.findUnique({where:{id}});
    if(!material)return NextResponse.json({error:'资料不存在。'},{status:404});
    if(options.provider==='oxr'){
      if(!oxrAvailable(material.mime)||options.continue)throw new Error('这份资料无法使用 OXR 识别。');
      if(options.confirmed!==true)throw new Error('请确认将原文件发送给 SoMark OXR 识别。');
    }
    const result=await extractMaterial(material,options.provider==='oxr'?{provider:'oxr'}:{continue:options.continue===true,reuse:options.reuse===true});
    return NextResponse.json({result},{headers:{'Cache-Control':'no-store'}});
  }catch(error){return errorResponse(error);}
}

export const GET = withWorkspace(handleGET);
export const POST = withWorkspace(handlePOST);
