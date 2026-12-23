// ffmpeg -framerate 15 -i studio/%03d.png -vf "format=yuv420p,hqdn3d=13:10:8:7,scale=480:405,nlmeans=s=8:p=5:r=7,format=rgb24" -start_number 0 studio/d%03d.png
// After Blender rendering and temporal denoising, pack 16 poses per sheet.
const sharp=require("sharp"),folder="assets/focus-scenes/nawa-studio-";
(async()=>{
 const path=i=>"studio/d"+String(i).padStart(3,"0")+".png";
 await sharp(path(43)).resize(320,180,{position:"centre"}).webp({quality:85}).toFile(folder+"thumb.webp");
 await sharp(path(0)).webp({quality:85}).toFile(folder+"idle.webp");
 for(let k=0;k<7;k++){
  const cells=Array.from({length:16},(_,i)=>({input:path(k*16+i),left:i%4*480,top:Math.floor(i/4)*405}));
  await sharp({create:{width:1920,height:1620,channels:3,background:"#112535"}}).composite(cells).webp({quality:72,effort:5}).toFile(folder+k+".webp");
 }
})().catch(e=>{console.error(e);process.exitCode=1});
