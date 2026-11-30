import {Router} from 'express';
import type {Request,Response} from 'express';
import multer from 'multer';
import {elevenLabsProvider} from '../providers/elevenLabsProvider.ts';
export const voiceCloneRouter=Router();
const BASE='https://api.elevenlabs.io/v1';
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:50*1024*1024,files:8}});
function apiKey(res:Response):string|null{const k=process.env.ELEVENLABS_API_KEY?.trim();if(!k){res.status(503).json({error:'Voice cloning is not configured. Add ELEVENLABS_API_KEY in Render Environment.'});return null;}return k;}
voiceCloneRouter.get('/voice-clones',async(_req,res)=>{try{res.json({configured:elevenLabsProvider.isConfigured(),voices:await elevenLabsProvider.listVoices()});}catch(e){res.status(502).json({error:e instanceof Error?e.message:'Could not load voice profiles.'});}});
voiceCloneRouter.post('/voice-clones',upload.array('files',8),async(req:Request,res:Response)=>{
 const k=apiKey(res);if(!k)return;
 try{
  const name=String(req.body?.name||'').trim().slice(0,80);
  const consent=req.body?.consent==='true';
  const files=(req.files||[]) as Express.Multer.File[];
  if(!name){res.status(400).json({error:'Give this voice a name.'});return;}
  if(!consent){res.status(400).json({error:'Confirm you have permission to clone this speaker.'});return;}
  if(!files.length){res.status(400).json({error:'Upload at least one audio sample.'});return;}
  const total=files.reduce((n,f)=>n+f.size,0);if(total>50*1024*1024){res.status(413).json({error:'Combined samples must be under 50 MB.'});return;}
  const form=new FormData();form.append('name',name);form.append('description',`Authorized voice profile for creative production. Gender: ${req.body?.gender==='Female'?'Female':'Male'}.`);
  for(const f of files)form.append('files',new Blob([f.buffer],{type:f.mimetype||'audio/mpeg'}),f.originalname||'voice-sample.mp3');
  const upstream=await fetch(`${BASE}/voices/add`,{method:'POST',headers:{'xi-api-key':k},body:form});
  const data=await upstream.json().catch(()=>({})) as Record<string,unknown>;
  if(!upstream.ok){res.status(upstream.status).json({error:String((data.detail as any)?.message||data.message||'ElevenLabs could not create this voice.')});return;}
  res.status(201).json(data);
 }catch(e){res.status(400).json({error:e instanceof Error?e.message:'Could not process uploaded audio.'});}
});
voiceCloneRouter.delete('/voice-clones/:voiceId',async(req,res)=>{const k=apiKey(res);if(!k)return;try{const r=await fetch(`${BASE}/voices/${encodeURIComponent(req.params.voiceId)}`,{method:'DELETE',headers:{'xi-api-key':k}});if(!r.ok){res.status(r.status).json({error:`ElevenLabs delete failed (${r.status}).`});return;}res.json({success:true});}catch(e){res.status(502).json({error:e instanceof Error?e.message:'Could not delete voice.'});}});
