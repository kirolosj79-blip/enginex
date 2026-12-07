// Fast canvas strip chart (min/max per pixel column → handles 1 kHz data smoothly).
import { CAP, clamp } from './engine.js';

export class Strip{
  constructor(cv,o){
    this.cv=cv;this.ctx=cv.getContext('2d');
    this.o=Object.assign({win:6,min:0,max:1,grid:[0,1],fmt:v=>v,series:[]},o);
    this.seen=0;this.rng=o.autoMin||100;
    this.ro=new ResizeObserver(()=>this.resize());this.ro.observe(cv);this.resize();
    if(o.drag)this.bindDrag();
  }
  resize(){const r=this.cv.getBoundingClientRect(),d=Math.min(window.devicePixelRatio||1,2);
    this.w=r.width;this.h=r.height;this.cv.width=Math.max(1,r.width*d|0);this.cv.height=Math.max(1,r.height*d|0);this.ctx.setTransform(d,0,0,d,0,0)}
  y(v){const o=this.o;return 8+(1-(v-o.min)/(o.max-o.min))*(this.h-16)}
  inv(py){const o=this.o;return o.min+(1-(py-8)/(this.h-16))*(o.max-o.min)}
  bindDrag(){
    const cv=this.cv,d=this.o.drag;let drag=false;
    const py=e=>e.clientY-cv.getBoundingClientRect().top;
    const near=e=>Math.abs(py(e)-this.y(d.get()))<12;
    cv.addEventListener('pointerdown',e=>{if(near(e)){drag=true;cv.setPointerCapture(e.pointerId)}});
    cv.addEventListener('pointermove',e=>{if(drag)d.set(clamp(this.inv(py(e)),d.min,d.max));else cv.style.cursor=near(e)?'ns-resize':'default'});
    cv.addEventListener('pointerup',()=>drag=false);
  }
  draw(now){
    const c=this.ctx,w=this.w,h=this.h,o=this.o; if(!w||!h||!this.cv.offsetParent)return;
    if(o.auto){const tgt=Math.max(o.autoMin,this.seen*1.2);this.rng+=(tgt-this.rng)*0.06;o.min=-this.rng;o.max=this.rng;o.grid=[-this.rng,-this.rng/2,0,this.rng/2,this.rng]}
    c.clearRect(0,0,w,h);
    const padL=38,padR=8,pw=w-padL-padR,win=o.win*1000,t0=now-win;
    if(o.drag&&o.drag.zone){const y=this.y(o.drag.get());c.fillStyle='rgba(255,84,112,.06)';c.fillRect(padL,8,pw,Math.max(0,y-8))}
    c.font='10px "JetBrains Mono",monospace';c.textBaseline='middle';c.textAlign='right';c.lineWidth=1;
    for(const g of o.grid){const y=Math.round(this.y(g))+.5;c.strokeStyle=g===0&&o.min<0?'rgba(160,200,255,.22)':'rgba(120,170,255,.09)';c.beginPath();c.moveTo(padL,y);c.lineTo(w-padR,y);c.stroke();c.fillStyle='rgba(150,175,225,.55)';c.fillText(o.fmt(g),padL-6,y)}
    for(let s=Math.ceil(t0/1000)*1000;s<now;s+=1000){const x=Math.round(padL+(s-t0)/win*pw)+.5;c.strokeStyle='rgba(120,170,255,.05)';c.beginPath();c.moveTo(x,6);c.lineTo(x,h-6);c.stroke()}
    let seen=0,any=false;const base=this.y(Math.max(o.min,0));
    for(const s of o.series){
      const L=s.L,arr=L[s.key];
      let k=0,idx=(L.head-1)&(CAP-1);while(k<L.n&&L.t[idx]>=t0){k++;idx=(idx-1)&(CAP-1)}
      const start=(L.head-k)&(CAP-1);
      const segs=[];let seg=null,bx=-1,mn=0,mx=0;
      const flush=()=>{if(bx<0)return;const y1=this.y(mn),y2=this.y(mx);if(!seg){seg=[];segs.push(seg)}seg.push(bx,y1);if(y2!==y1)seg.push(bx,y2);bx=-1};
      for(let j=0;j<k;j++){
        const i=(start+j)&(CAP-1),v=arr[i];
        if(v!==v){flush();seg=null;continue}
        const a=v<0?-v:v;if(a>seen)seen=a;
        const px=Math.round(padL+(L.t[i]-t0)/win*pw);
        if(px!==bx){flush();bx=px;mn=mx=v}else{if(v<mn)mn=v;if(v>mx)mx=v}
      }
      flush();
      for(const sg of segs){
        if(sg.length<4)continue;any=true;
        const p=new Path2D();p.moveTo(sg[0],sg[1]);for(let q=2;q<sg.length;q+=2)p.lineTo(sg[q],sg[q+1]);
        if(s.fill){const f=new Path2D(p);f.lineTo(sg[sg.length-2],base);f.lineTo(sg[0],base);f.closePath();
          const g=c.createLinearGradient(0,0,0,h);g.addColorStop(0,s.color+'55');g.addColorStop(1,s.color+'00');c.fillStyle=g;c.fill(f)}
        c.strokeStyle=s.color;c.lineWidth=s.lw||1.5;c.shadowColor=s.color;c.shadowBlur=s.glow??6;c.stroke(p);c.shadowBlur=0;
      }
      const last=segs[segs.length-1];
      if(last&&last.length>=2){const lx=last[last.length-2],ly=last[last.length-1];if(lx>w-padR-14){c.fillStyle=s.color;c.shadowColor=s.color;c.shadowBlur=10;c.beginPath();c.arc(lx,ly,2.6,0,7);c.fill();c.shadowBlur=0}}
    }
    this.seen=seen;
    if(o.drag){const d=o.drag,y=Math.round(this.y(d.get()))+.5;c.save();c.setLineDash([5,4]);c.strokeStyle='#ff5470';c.lineWidth=1.3;c.beginPath();c.moveTo(padL,y);c.lineTo(w-padR,y);c.stroke();c.restore();
      const txt=d.label(d.get())+'  ⇕';c.font='600 10px "JetBrains Mono",monospace';const tw=c.measureText(txt).width+12;
      c.fillStyle='rgba(40,8,20,.85)';c.strokeStyle='rgba(255,84,112,.8)';c.beginPath();c.roundRect(w-padR-tw-4,y-9,tw,18,6);c.fill();c.stroke();c.fillStyle='#ffc2cd';c.textAlign='left';c.fillText(txt,w-padR-tw+2,y)}
    if(!any&&o.idle){c.textAlign='center';c.fillStyle='rgba(142,163,204,.6)';c.font='12px Sora,sans-serif';c.fillText(o.idle(),padL+pw/2,h/2)}
  }
}

// one requestAnimationFrame loop draws every mounted chart
const charts = new Set();
let running = false;
function loop(now) { for (const c of charts) c.draw(now); requestAnimationFrame(loop); }
export function registerChart(c) { charts.add(c); if (!running) { running = true; requestAnimationFrame(loop); } return () => { charts.delete(c); c.ro.disconnect(); }; }
