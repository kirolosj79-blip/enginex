// 3-D holographic anatomical avatar (three.js). Mounted by <AvatarCard/>.
// Legs are driven in the vertex shader from the sensor angles; the camera orbits 360°.
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js';
import {RenderPass} from 'three/addons/postprocessing/RenderPass.js';
import {UnrealBloomPass} from 'three/addons/postprocessing/UnrealBloomPass.js';
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';
import {engine} from '../core/engine.js';

export function createAvatar({host,card,fb,labels,alertEl,aiSvg,getAiActive,fpsEl}){
// Anatomy: BodyParts3D © DBCLS (CC BY 4.0), packaged by open-anatomy-3d (MIT / CC BY 4.0)
const MODEL_URLS=[import.meta.env.BASE_URL+'models/anatomy-male.glb',          // bundled → works offline on the hub WiFi
                  'https://cdn.jsdelivr.net/npm/open-anatomy-3d@0.1.0/models/anatomy-male.glb',
                  'https://unpkg.com/open-anatomy-3d@0.1.0/models/anatomy-male.glb'];

let alive=true,raf=0;const offs=[];
const on=(ev,fn)=>{window.addEventListener(ev,fn);offs.push(()=>window.removeEventListener(ev,fn))};
const EX=engine, D=Math.PI/180, V=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);
let renderer;
try{renderer=new THREE.WebGLRenderer({antialias:true,powerPreference:'high-performance'})}catch(e){fb.textContent='WebGL not available on this device.';return {dispose(){}}}
renderer.setPixelRatio(Math.min(devicePixelRatio,2));
host.appendChild(renderer.domElement);
fb.textContent='Loading anatomical hologram…';

const scene=new THREE.Scene();
scene.background=new THREE.Color('#030818');
scene.fog=new THREE.FogExp2('#030818',0.12);
const camera=new THREE.PerspectiveCamera(28,1,0.05,60);
const controls=new OrbitControls(camera,renderer.domElement);
controls.enableDamping=true;controls.dampingFactor=0.08;controls.minDistance=1.2;controls.maxDistance=9;controls.enablePan=false;
controls.autoRotate=true;controls.autoRotateSpeed=2.2;            // slow 360° turntable like the reference video
controls.maxPolarAngle=Math.PI*.62;controls.minPolarAngle=Math.PI*.3;

const composer=new EffectComposer(renderer);
composer.addPass(new RenderPass(scene,camera));
const bloom=new UnrealBloomPass(new THREE.Vector2(512,512),0.55,0.5,0.32);
composer.addPass(bloom);composer.addPass(new OutputPass());

/* ---------- shared helpers ---------- */
const timed=[];
function holo(color,{power=2.0,int=1,base=0.025}={}){
  const m=new THREE.ShaderMaterial({
    uniforms:{uColor:{value:new THREE.Color(color)},uPower:{value:power},uInt:{value:int},uBase:{value:base},uTime:{value:0}},
    vertexShader:`varying vec3 vN;varying vec3 vV;
      void main(){vec4 wp=modelMatrix*vec4(position,1.);vN=normalize(mat3(modelMatrix)*normal);vV=normalize(cameraPosition-wp.xyz);gl_Position=projectionMatrix*viewMatrix*wp;}`,
    fragmentShader:`uniform vec3 uColor;uniform float uPower,uInt,uBase,uTime;varying vec3 vN;varying vec3 vV;
      void main(){float f=pow(1.-abs(dot(normalize(vN),normalize(vV))),uPower);gl_FragColor=vec4(uColor*(.25+f*1.1),(uBase+f*.75)*uInt);}`,
    transparent:true,depthWrite:false,blending:THREE.AdditiveBlending});
  timed.push(m.uniforms);return m;
}
function glowTex(){const c=document.createElement('canvas');c.width=c.height=128;const g=c.getContext('2d');
  const r=g.createRadialGradient(64,64,0,64,64,64);r.addColorStop(0,'rgba(255,255,255,1)');r.addColorStop(.22,'rgba(255,255,255,.6)');r.addColorStop(1,'rgba(255,255,255,0)');
  g.fillStyle=r;g.fillRect(0,0,128,128);const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;return t}
function ringTex(){const c=document.createElement('canvas');c.width=c.height=128;const g=c.getContext('2d');
  g.strokeStyle='#fff';g.lineWidth=7;g.shadowColor='#fff';g.shadowBlur=12;g.beginPath();g.arc(64,64,48,0,7);g.stroke();
  const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;return t}
const GLOW=glowTex(),RING=ringTex();
const add=(parent,geo,mat,pos=[0,0,0],scl=[1,1,1],rot=[0,0,0])=>{const m=new THREE.Mesh(geo,mat);m.position.set(...pos);m.scale.set(...scl);m.rotation.set(...rot);parent.add(m);return m};
const lineMat=(c,o=.6)=>new THREE.MeshBasicMaterial({color:c,transparent:true,opacity:o,blending:THREE.AdditiveBlending,depthWrite:false});
const ORANGE=new THREE.Color('#ff9a2e'),RED=new THREE.Color('#ff3355'),WARM=new THREE.Color('#ffe0b0');

/* ---------- joint glows ---------- */
const joints=[];
function jointGlow(obj,size,leg=null,kind='',color=null){
  const g=new THREE.Group();scene.add(g);
  const base=color?new THREE.Color(color):ORANGE.clone();
  const core=new THREE.Mesh(new THREE.SphereGeometry(size*.16,16,12),new THREE.MeshBasicMaterial({color:base.clone(),transparent:true}));g.add(core);
  const sp=new THREE.Sprite(new THREE.SpriteMaterial({map:GLOW,color:base.clone(),transparent:true,blending:THREE.AdditiveBlending,depthWrite:false,opacity:.9}));sp.scale.setScalar(size);g.add(sp);
  const halo=new THREE.Sprite(new THREE.SpriteMaterial({map:GLOW,color:new THREE.Color(color||'#ff7a1a'),transparent:true,blending:THREE.AdditiveBlending,depthWrite:false,opacity:.18}));halo.scale.setScalar(size*2.2);g.add(halo);
  const j={obj,g,core,sp,size,leg,kind,base};joints.push(j);return j;
}
const sticks=[];const stickMat=lineMat('#e8f7ff',.8);
function stick(a,b,r=.011){const m=new THREE.Mesh(new THREE.CylinderGeometry(r*.75,r,1,8,1),stickMat);scene.add(m);sticks.push({a,b,m});}
const _a=V(),_b=V(),UP=V(0,1,0),DOWN=V(0,-1,0);
function updateSticks(){for(const s of sticks){s.a.getWorldPosition(_a);s.b.getWorldPosition(_b);const len=_a.distanceTo(_b);
  s.m.position.lerpVectors(_a,_b,.5);s.m.scale.set(1,Math.max(.001,len*.9),1);s.m.quaternion.setFromUnitVectors(UP,_b.sub(_a).normalize())}}

/* ---------- hexagonal holo platform (like the video) ---------- */
const floor=new THREE.Group();scene.add(floor);
const hexPts=(r,y=0)=>{const a=[];for(let i=0;i<=6;i++){const t=i/6*Math.PI*2+Math.PI/6;a.push(V(Math.cos(t)*r,y,Math.sin(t)*r))}return a};
const hexLine=(r,c,o,y=.003)=>{const l=new THREE.Line(new THREE.BufferGeometry().setFromPoints(hexPts(r,y)),new THREE.LineBasicMaterial({color:c,transparent:true,opacity:o,blending:THREE.AdditiveBlending}));floor.add(l);return l};
const slab=new THREE.CylinderGeometry(.8,.86,.05,6,1);slab.rotateY(Math.PI/6);
add(floor,slab,holo('#2a64ff',{power:.9,int:.45,base:.16}),[0,-.026,0]);
floor.add(new THREE.LineSegments(new THREE.EdgesGeometry(slab),new THREE.LineBasicMaterial({color:'#6fc2ff',transparent:true,opacity:.9,blending:THREE.AdditiveBlending})).translateY(-.026));
const hx1=hexLine(.62,'#7fd2ff',.55),hx2=hexLine(.38,'#7fd2ff',.35);hexLine(1.25,'#3d6fd8',.25,-.04);hexLine(1.7,'#2b4fa8',.15,-.05);
{const sp=[];const o=hexPts(.8,.004);for(let i=0;i<6;i++)sp.push(V(0,.004,0),o[i]);floor.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(sp),new THREE.LineBasicMaterial({color:'#4d8fff',transparent:true,opacity:.22,blending:THREE.AdditiveBlending})))}
add(floor,new THREE.CircleGeometry(.55,64),new THREE.MeshBasicMaterial({map:GLOW,color:'#4fa8ff',transparent:true,opacity:.85,blending:THREE.AdditiveBlending,depthWrite:false}),[0,.006,0],[1,1,1],[-Math.PI/2,0,0]);
const ringMat=c=>new THREE.MeshBasicMaterial({color:c,transparent:true,opacity:.7,blending:THREE.AdditiveBlending,depthWrite:false,side:THREE.DoubleSide});
const alarmRing=add(floor,new THREE.RingGeometry(.66,.72,6,1,Math.PI/6),ringMat('#ff3355'),[0,.008,0],[1,1,1],[-Math.PI/2,0,0]);alarmRing.material.opacity=0;
const backGlow=new THREE.Sprite(new THREE.SpriteMaterial({map:GLOW,color:'#1d4fd8',transparent:true,opacity:.18,blending:THREE.AdditiveBlending,depthWrite:false}));backGlow.scale.set(2.4,3.2,1);backGlow.position.set(0,1.0,0);scene.add(backGlow);
const scanRing=add(scene,new THREE.RingGeometry(.34,.345,6,1,Math.PI/6),ringMat('#7fd2ff'),[0,0,0],[1,1,1],[-Math.PI/2,0,0]);scanRing.material.opacity=.25;
// star field
const PN=900,pp=new Float32Array(PN*3),pv=new Float32Array(PN);
for(let i=0;i<PN;i++){const a=Math.random()*Math.PI*2,r=.6+Math.random()*5;pp[i*3]=Math.cos(a)*r;pp[i*3+1]=Math.random()*4-.5;pp[i*3+2]=Math.sin(a)*r;pv[i]=.01+Math.random()*.05}
const pg=new THREE.BufferGeometry();pg.setAttribute('position',new THREE.BufferAttribute(pp,3));
scene.add(new THREE.Points(pg,new THREE.PointsMaterial({color:'#8cc4ff',size:.014,transparent:true,opacity:.7,blending:THREE.AdditiveBlending,depthWrite:false})));

/* ---------- sensor hardware on the body ---------- */
const ACC={};
function makeBoard(col,size=[.02,.1,.065]){
  const g=new THREE.Group();scene.add(g);
  const geo=new THREE.BoxGeometry(...size);const mat=holo(col,{power:1.1,int:1.7,base:.4});g.add(new THREE.Mesh(geo,mat));
  const edge=new THREE.LineSegments(new THREE.EdgesGeometry(geo),new THREE.LineBasicMaterial({color:col,transparent:true,blending:THREE.AdditiveBlending}));g.add(edge);
  const led=new THREE.Sprite(new THREE.SpriteMaterial({map:GLOW,color:col,transparent:true,blending:THREE.AdditiveBlending,depthWrite:false}));led.scale.setScalar(.09);g.add(led);
  return {g,mat,edge,led};
}
function wire(col){const n=24;const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.BufferAttribute(new Float32Array(n*3),3));
  const l=new THREE.Line(geo,new THREE.LineBasicMaterial({color:col,transparent:true,opacity:.85,blending:THREE.AdditiveBlending}));l.frustumCulled=false;scene.add(l);return {l,n}}
function setWire(w,a,b,c){const arr=w.l.geometry.attributes.position.array;for(let i=0;i<w.n;i++){const t=i/(w.n-1),u=1-t;
  arr[i*3]=u*u*a.x+2*u*t*c.x+t*t*b.x;arr[i*3+1]=u*u*a.y+2*u*t*c.y+t*t*b.y;arr[i*3+2]=u*u*a.z+2*u*t*c.z+t*t*b.z}w.l.geometry.attributes.position.needsUpdate=true}
for(const [s,col] of [['R','#3ee0ff'],['L','#b48cff']]){
  const b=makeBoard(col);
  const quadMat=holo('#ff8a3d',{power:1.2,int:.2,base:.14});
  const quad=new THREE.Mesh(new THREE.CapsuleGeometry(.04,.16,8,16),quadMat);quad.scale.set(1,1,.6);scene.add(quad);
  const pads=[0,1].map(()=>{const p=new THREE.Mesh(new THREE.CylinderGeometry(.016,.016,.006,20),new THREE.MeshBasicMaterial({color:'#3dffa8',transparent:true}));scene.add(p);return p});
  ACC[s]={board:b.g,bMat:b.mat,edge:b.edge,led:b.led,col:new THREE.Color(col),quad,quadMat,pads,wPad:wire('#7dffc4'),wHub:wire(col)};
}
const HUB3=makeBoard('#5b8cff',[.09,.06,.025]);HUB3.led.scale.setScalar(.14);
const hubLbl=null;

/* =========================================================================
   RIG A — anatomical hologram (skin + real skeleton), legs driven in the shader
   ========================================================================= */
const PIV={hip:[.088,.893,-.02],knee:[.084,.462,-.012],ankle:[.082,.078,-.03],sh:[.178,1.392,-.025],el:[.218,1.117,-.025],wr:[.255,.893,.005]};
const pv3=(k,sg)=>V(PIV[k][0]*sg,PIV[k][1],PIV[k][2]);
const U={uMhL:{value:new THREE.Matrix4()},uMhR:{value:new THREE.Matrix4()},uMkL:{value:new THREE.Matrix4()},uMkR:{value:new THREE.Matrix4()},uMaL:{value:new THREE.Matrix4()},uMaR:{value:new THREE.Matrix4()}};
const ANAT_VS=`
uniform mat4 uMhL,uMhR,uMkL,uMkR,uMaL,uMaR;uniform float uMode,uSide;
varying vec3 vN;varying vec3 vV;varying vec3 vW;
void main(){
  vec4 wp=modelMatrix*vec4(position,1.);vec3 p=wp.xyz;vec3 n=normalize(mat3(modelMatrix)*normal);
  float sd=uMode>.5?uSide:(p.x>=0.?1.:-1.);
  mat4 Mh=sd>0.?uMhL:uMhR;mat4 Mk=sd>0.?uMkL:uMkR;mat4 Ma=sd>0.?uMaL:uMaR;
  vec4 q=vec4(p,1.);vec3 m=n;
  if(uMode>2.5){q=Mh*Mk*Ma*q;m=mat3(Mh)*mat3(Mk)*mat3(Ma)*m;}
  else if(uMode>1.5){q=Mh*Mk*q;m=mat3(Mh)*mat3(Mk)*m;}
  else if(uMode>.5){q=Mh*q;m=mat3(Mh)*m;}
  else if(uMode>-.5){
    float y=p.y,mask=1.;
    if(y>.72){vec2 t=vec2(sd*.087,-.015);float k=clamp((1.117-y)/.39,0.,1.);vec2 a=vec2(sd*mix(.218,.27,k),0.);
      mask=smoothstep(-.012,.012,length(p.xz-a)-length(p.xz-t)*.85);}
    float wh=(1.-smoothstep(.86,.985,y))*smoothstep(0.,.03,abs(p.x))*mask;
    float wk=(1.-smoothstep(.42,.52,y))*mask;float wa=(1.-smoothstep(.065,.115,y))*mask;
    q.xyz=mix(q.xyz,(Ma*q).xyz,wa);m=normalize(mix(m,mat3(Ma)*m,wa));
    q.xyz=mix(q.xyz,(Mk*q).xyz,wk);m=normalize(mix(m,mat3(Mk)*m,wk));
    q.xyz=mix(q.xyz,(Mh*q).xyz,wh);m=normalize(mix(m,mat3(Mh)*m,wh));
  }
  vW=q.xyz;vN=normalize(m);vV=normalize(cameraPosition-q.xyz);
  gl_Position=projectionMatrix*viewMatrix*q;
}`;
const ANAT_FS=`
uniform vec3 uColor,uDeep;uniform float uPower,uInt,uBase,uTime;
varying vec3 vN;varying vec3 vV;varying vec3 vW;
void main(){float fr=pow(1.-abs(dot(normalize(vN),normalize(vV))),uPower);
  float scan=.9+.1*sin(vW.y*150.-uTime*4.);float band=smoothstep(.015,0.,abs(fract(vW.y*.35-uTime*.12)-.5)-.48);
  gl_FragColor=vec4(mix(uDeep,uColor,fr)*(.55+fr*.8),((uBase+fr*.62)*scan+band*.08)*uInt);}`;
function anatMat({color,deep,power=1.6,int=1,base=.05,mode=0,side=1}){
  const m=new THREE.ShaderMaterial({uniforms:Object.assign({uColor:{value:new THREE.Color(color)},uDeep:{value:new THREE.Color(deep)},uPower:{value:power},uInt:{value:int},uBase:{value:base},uTime:{value:0},uMode:{value:mode},uSide:{value:side}},U),
    vertexShader:ANAT_VS,fragmentShader:ANAT_FS,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending});
  timed.push(m.uniforms);return m;
}
function buildAnatomy(gltf){
  const model=gltf.scene;scene.add(model);model.updateMatrixWorld(true);
  const skinM=anatMat({color:'#7cc8ff',deep:'#1846d8',power:1.9,int:.85,base:.045,mode:0});
  const boneM=anatMat({color:'#e6f4ff',deep:'#4f8fff',power:1.3,int:.42,base:.07,mode:-1});
  const legBone={},quadM={};
  for(const s of ['R','L']){const sd=s==='L'?1:-1;
    legBone[s]=[1,2,3].map(md=>anatMat({color:'#fff1de',deep:'#ff9a3d',power:1.2,int:.6,base:.12,mode:md,side:sd}));
    quadM[s]=anatMat({color:'#ffc27a',deep:'#ff6a1a',power:1.1,int:.15,base:.12,mode:1,side:sd});}
  const group=o=>{let p=o;while(p.parent&&p.parent!==model)p=p.parent;return p.name};
  // material cache per (look, deformation mode, side)
  const LOOK={
    muscle:{color:'#8fd0ff',deep:'#1b4fd6',power:1.7,int:.62,base:.065},
    organ:{color:'#ff9ec0',deep:'#c2185b',power:1.4,int:.55,base:.06},
    artery:{color:'#ff7a85',deep:'#d81b3c',power:1.2,int:.7,base:.1},
    vein:{color:'#8ab4ff',deep:'#2a4fd8',power:1.2,int:.7,base:.1},
    nerve:{color:'#ffe27a',deep:'#e0a800',power:1.2,int:.8,base:.12}};
  const cache={};
  const mat=(look,mode=-1,side=1)=>{const k=look+mode+side;return cache[k]||(cache[k]=anatMat(Object.assign({mode,side},LOOK[look])))};
  const LAYERS={skin:[],muscles:[],skeleton:[],organs:[],vessels:[],nerves:[]};
  const HIDE=/^(intercostals|diaphragm|pelvic_floor|iliopsoas|rotator_cuff)/;
  let skinMesh=null;
  model.traverse(o=>{
    if(!o.isMesh)return;o.frustumCulled=false;
    const g=group(o),n=o.name,s=/_r$/.test(n)?'R':/_l$/.test(n)?'L':null,sd=s==='L'?1:-1;
    if(g==='skin'){o.material=skinM;o.renderOrder=3;skinMesh=o;LAYERS.skin.push(o);return}
    if(g==='skeleton'){
      if(s&&/^(femur)/.test(n))o.material=legBone[s][0];
      else if(s&&/^(patella|lower_leg)/.test(n))o.material=legBone[s][1];
      else if(s&&/^foot_/.test(n))o.material=legBone[s][2];
      else o.material=boneM;
      o.renderOrder=1;LAYERS.skeleton.push(o);return}
    if(g==='muscles'){
      if(s&&/^quadriceps/.test(n)){o.material=quadM[s];o.renderOrder=2;return}          // EMG site — always shown
      if(HIDE.test(n)){o.visible=false;return}
      if(s&&/^(hamstrings|adductors)/.test(n))o.material=mat('muscle',1,sd);
      else if(s&&/^(calf|shin_muscles)/.test(n))o.material=mat('muscle',2,sd);
      else if(s&&/^foot_muscles/.test(n))o.material=mat('muscle',3,sd);
      else if(/^gluteal/.test(n))o.material=mat('muscle',0);
      else o.material=mat('muscle',-1);
      o.renderOrder=2;LAYERS.muscles.push(o);return}
    if(g==='organs'){o.material=mat('organ',-1);o.renderOrder=2;LAYERS.organs.push(o);return}
    if(g==='vessels'){const leg=/_leg_/.test(n);o.material=mat(/^(veins|vena)/.test(n)?'vein':'artery',leg?0:-1);o.renderOrder=2;LAYERS.vessels.push(o);return}
    if(g==='nerves'){o.material=mat('nerve',/spinal/.test(n)?-1:-1);o.renderOrder=2;LAYERS.nerves.push(o);return}
    o.visible=false;
  });
  const applyLayers=()=>{const Ly=EX.layers||{};for(const k in LAYERS)for(const o of LAYERS[k])o.visible=!!Ly[k];
    skinM.uniforms.uInt.value=Ly.muscles?.5:.85;skinM.uniforms.uPower.value=Ly.muscles?2.3:1.9;
    boneM.uniforms.uInt.value=Ly.muscles?.32:.42;};
  applyLayers();on('ex-layers',applyLayers);
  // joint markers (dummies whose world position we update)
  const dummy=()=>{const o=new THREE.Object3D();scene.add(o);return o};
  const legs={},rest={};
  for(const s of ['R','L']){const sg=s==='L'?1:-1;
    legs[s]={hip:dummy(),knee:dummy(),ankle:dummy()};
    rest[s]={H:pv3('hip',sg),K:pv3('knee',sg),A:pv3('ankle',sg)};
    legs[s].hip.position.copy(rest[s].H);
    jointGlow(legs[s].hip,.2,s,'hip');jointGlow(legs[s].knee,.2,s,'knee');jointGlow(legs[s].ankle,.15,s,'ankle');
    for(const [k,sz] of [['sh',.18],['el',.15],['wr',.12]]){const d=dummy();d.position.copy(pv3(k,sg));jointGlow(d,sz)}
  }
  for(let i=0;i<10;i++){const d=dummy();d.position.set(0,1.0+i*.057,-.075+(i>5?(i-5)*.004:0));jointGlow(d,.07,null,'spine','#ffe6c2')}
  // anchor points on the real skin surface (ray-cast in rest pose)
  const rc=new THREE.Raycaster();
  const hit=(o,d,fb,off=.012)=>{rc.set(o,d.clone().normalize());const h=skinMesh?rc.intersectObject(skinMesh,false)[0]:null;return h?h.point.clone().addScaledVector(d.clone().normalize(),-off):fb};
  const anch={};
  for(const s of ['R','L']){const sg=s==='L'?1:-1;
    anch[s]={
      boardT:hit(V(sg*.6,.70,-.01),V(-sg,0,0),V(sg*.165,.70,-.01),.014),
      boardS:hit(V(sg*.6,.30,-.02),V(-sg,0,0),V(sg*.13,.30,-.02),.012),
      pad0:hit(V(sg*.09,.74,.6),V(0,0,-1),V(sg*.09,.74,.085),.004),
      pad1:hit(V(sg*.09,.61,.6),V(0,0,-1),V(sg*.09,.61,.08),.004)};
  }
  const hubP=hit(V(0,.99,.6),V(0,0,-1),V(0,.99,.12),.016);
  HUB3.g.position.copy(hubP);

  const E=new THREE.Euler(),Mt=new THREE.Matrix4(),Mt2=new THREE.Matrix4(),R4=new THREE.Matrix4();
  const pivot=(out,c,ex,ey,ez)=>{E.set(ex,ey,ez,'XYZ');R4.makeRotationFromEuler(E);Mt.makeTranslation(c.x,c.y,c.z);Mt2.makeTranslation(-c.x,-c.y,-c.z);return out.copy(Mt).multiply(R4).multiply(Mt2)};
  const M={R:{h:new THREE.Matrix4(),hk:new THREE.Matrix4(),hka:new THREE.Matrix4()},L:{h:new THREE.Matrix4(),hk:new THREE.Matrix4(),hka:new THREE.Matrix4()}};
  const qq=new THREE.Quaternion(),tmp=V(),tmp2=V(),ctl=V();
  return {
    legs,fwdQ:new THREE.Quaternion(),
    update(dt,P){
      for(const s of ['R','L']){const p=P[s],r=rest[s],Ms=s==='L'?['uMhL','uMkL','uMaL']:['uMhR','uMkR','uMaR'];
        pivot(U[Ms[0]].value,r.H,p.hx,p.hy,p.hz);pivot(U[Ms[1]].value,r.K,p.kx,0,0);pivot(U[Ms[2]].value,r.A,p.fx,0,0);
        M[s].h.copy(U[Ms[0]].value);M[s].hk.copy(M[s].h).multiply(U[Ms[1]].value);M[s].hka.copy(M[s].hk).multiply(U[Ms[2]].value);
        legs[s].knee.position.copy(r.K).applyMatrix4(M[s].h);legs[s].ankle.position.copy(r.A).applyMatrix4(M[s].hk);
      }
    },
    place(s,A,L){
      const sg=s==='L'?1:-1,an=anch[s],shank=L.mount==='shank',Mb=shank?M[s].hk:M[s].h;
      A.quad.visible=false;A.quadMat=quadM[s];
      A.board.position.copy(shank?an.boardS:an.boardT).applyMatrix4(Mb);qq.setFromRotationMatrix(Mb);A.board.quaternion.copy(qq);
      A.pads[0].position.copy(an.pad0).applyMatrix4(M[s].h);A.pads[1].position.copy(an.pad1).applyMatrix4(M[s].h);
      for(const p of A.pads){p.quaternion.copy(qq).multiply(new THREE.Quaternion().setFromAxisAngle(V(1,0,0),Math.PI/2))}
      // wires: electrodes → board → center hub
      tmp.lerpVectors(A.pads[1].position,A.board.position,.5);ctl.copy(tmp).add(tmp2.set(sg*.03,-.02,.05).applyQuaternion(qq));
      setWire(A.wPad,A.pads[0].position,A.board.position,ctl.copy(A.pads[1].position).add(tmp2.set(sg*.05,0,.02)));
      ctl.lerpVectors(A.board.position,HUB3.g.position,.5).add(tmp2.set(sg*.09,.02,.07));
      setWire(A.wHub,A.board.position,HUB3.g.position,ctl);
    },
    target(name,out){
      if(name==='hub')return out.copy(HUB3.g.position);
      if(name==='spine')return out.set(0,1.2,-.07);
      const [s,k]=name.split('.');
      if(k==='quad')return out.lerpVectors(ACC[s].pads[0].position,ACC[s].pads[1].position,.5);
      if(k==='board')return out.copy(ACC[s].board.position);
      return legs[s][k]?out.copy(legs[s][k].position):out.set(0,1,0);
    }
  };
}

/* =========================================================================
   RIG B — procedural fallback (no internet for the model file)
   ========================================================================= */
function buildProc(){
  const root=new THREE.Group();scene.add(root);
  const mat=holo('#3b8bff',{power:1.8,int:1});
  const cap=(r,len)=>new THREE.CapsuleGeometry(r,Math.max(.01,len),10,24);
  const pelvis=new THREE.Group();pelvis.position.y=.98;root.add(pelvis);
  add(pelvis,new THREE.SphereGeometry(.13,40,24),mat,[0,0,0],[1.35,.72,.9]);
  const spine=new THREE.Group();spine.position.y=.05;pelvis.add(spine);
  add(spine,cap(.12,.1),mat,[0,.12,0],[1.12,1,.78]);add(spine,cap(.155,.14),mat,[0,.32,0],[1.3,1,.78]);
  add(spine,cap(.045,.06),mat,[0,.53,0]);add(spine,new THREE.SphereGeometry(.1,40,28),mat,[0,.69,.005],[.9,1.14,1]);
  const neck=new THREE.Group();neck.position.y=.5;spine.add(neck);
  const legs={};
  for(const [s,sg] of [['R',-1],['L',1]]){
    const sh=new THREE.Group();sh.position.set(sg*.21,.45,0);sh.rotation.z=sg*.13;spine.add(sh);add(sh,cap(.046,.22),mat,[0,-.145,0]);
    const el=new THREE.Group();el.position.y=-.29;sh.add(el);add(el,cap(.038,.2),mat,[0,-.13,0]);
    jointGlow(sh,.13);jointGlow(el,.11);
    const hip=new THREE.Group();hip.position.set(sg*.1,-.03,0);pelvis.add(hip);add(hip,cap(.072,.3),mat,[0,-.22,0]);
    const knee=new THREE.Group();knee.position.y=-.44;hip.add(knee);add(knee,cap(.053,.3),mat,[0,-.2,0]);
    const ankle=new THREE.Group();ankle.position.y=-.42;knee.add(ankle);add(ankle,cap(.036,.12),mat,[0,-.045,.055],[1,1,1],[Math.PI/2,0,0]);
    stick(hip,knee,.015);stick(knee,ankle,.013);
    jointGlow(hip,.17,s,'hip');jointGlow(knee,.16,s,'knee');jointGlow(ankle,.12,s,'ankle');
    legs[s]={hip,knee,ankle};
  }
  stick(pelvis,neck,.013);
  HUB3.g.position.set(0,.98,.13);
  for(const s of ['R','L']){ACC[s].wPad.l.visible=false;ACC[s].wHub.l.visible=false}
  return {legs,fwdQ:new THREE.Quaternion(),update(dt,P){
    for(const s of ['R','L']){const l=legs[s],p=P[s];l.hip.rotation.set(p.hx,p.hy,p.hz);l.knee.rotation.set(p.kx,0,0);l.ankle.rotation.set(p.fx,0,0)}
    root.updateMatrixWorld(true);},
    target(name,out){if(name==='hub')return out.copy(HUB3.g.position);if(name==='spine')return out.set(0,1.2,0);
      const [s,k]=name.split('.');if(k==='quad')return out.copy(ACC[s].quad.position);if(k==='board')return out.copy(ACC[s].board.position);
      return (legs[s][k]||legs[s].hip).getWorldPosition(out)}};
}

/* ---------- pose from sensor data ---------- */
const P={R:{},L:{}};
for(const s of ['R','L'])Object.assign(P[s],{hx:0,hy:0,hz:0,kx:0,fx:0,gxf:0,sg:s==='R'?-1:1});
function computePose(dt){
  const walk=EX.avMode==='walk',k=Math.min(1,dt*14);
  for(const s of ['R','L']){
    const L=EX.LEGS[s],lv=L.last,p=P[s],sg=p.sg;
    const X=Math.max(-90,Math.min(90,lv.ax)),Y=Math.max(-90,Math.min(90,lv.ay)),Z=Math.max(-90,Math.min(90,lv.az));
    p.gxf+=(lv.gx-p.gxf)*Math.min(1,dt*8);
    let t;
    if(L.mount==='shank') t={hx:0,hy:0,hz:0,kx:Math.max(0,X)*D};
    else{
      const kneeEst=walk?Math.max(0,Math.min(62,.8*p.gxf+3)):0;     // walk mode: knee estimated from thigh swing speed
      t={hx:-X*D,hy:-sg*Z*D,hz:sg*Y*D,kx:kneeEst*D};
    }
    for(const key in t)p[key]+=(t[key]-p[key])*k;
    p.fx=walk?-(p.hx+p.kx)*.8:0;
  }
}

/* ---------- accessories: generic geometry for the fallback, shared colouring ---------- */
const hp=V(),kp=V(),ap=V(),dir=V(),lat=V(),fwd=V(),mid=V();
function placeAcc(rig,s,now){
  const L=EX.LEGS[s],A=ACC[s];
  if(rig.place)rig.place(s,A,L);
  else{
    const l=rig.legs[s],sg=P[s].sg;
    l.hip.getWorldPosition(hp);l.knee.getWorldPosition(kp);l.ankle.getWorldPosition(ap);
    const shank=L.mount==='shank',a=shank?kp:hp,b=shank?ap:kp;
    dir.subVectors(b,a).normalize();lat.set(sg,0,0);lat.addScaledVector(dir,-lat.dot(dir)).normalize();
    mid.lerpVectors(a,b,.4);A.board.position.copy(mid).addScaledVector(lat,shank?.07:.095);A.board.quaternion.setFromUnitVectors(DOWN,dir);
    const td=V().subVectors(kp,hp).normalize(),tf=V(0,0,1);tf.addScaledVector(td,-tf.dot(td)).normalize();
    A.quad.position.lerpVectors(hp,kp,.45).addScaledVector(tf,.075);A.quad.quaternion.setFromUnitVectors(DOWN,td);
    A.pads[0].position.lerpVectors(hp,kp,.33).addScaledVector(tf,.09);A.pads[1].position.lerpVectors(hp,kp,.58).addScaledVector(tf,.085);
  }
  const lv=L.last,on=lv.dig>.5,emg=Math.min(1,lv.emg/2.4),viol=now<L.violUntil,focus=EX.view==='B'||EX.view===s;
  A.quadMat.uniforms.uInt.value+=((.1+emg*1.3+(on?.5:0))*(focus?1:.35)-A.quadMat.uniforms.uInt.value)*.3;
  A.pads.forEach(p=>p.material.color.set(on?'#ff9a4d':'#3dffa8'));
  const c=viol?RED:A.col;A.bMat.uniforms.uColor.value.copy(c);A.edge.material.color.copy(c);A.led.material.color.copy(c);
  A.led.material.opacity=.4+.6*Math.abs(Math.sin(now/1000*(viol?14:8)));
  A.bMat.uniforms.uInt.value=focus?1.7:.6;A.wHub.l.material.opacity=focus?.85:.3;A.wPad.l.material.opacity=focus?.85:.3;
}

/* ---------- labels, AI callout ---------- */
const lblHost=labels;lblHost.innerHTML='';
const mk=cls=>{const d=document.createElement('div');d.className='av-lbl '+cls;lblHost.appendChild(d);return d};
const LBL={};for(const s of ['R','L'])LBL[s]={hip:mk(s),board:mk(s)};
const hubL=mk('H');
const v3=V();
function proj(objOrVec){(objOrVec.isVector3?v3.copy(objOrVec):objOrVec.getWorldPosition(v3)).project(camera);
  return {x:(v3.x*.5+.5)*host.clientWidth,y:(-v3.y*.5+.5)*host.clientHeight,ok:v3.z<1}}
function place(el,obj,dx,dy,show){
  if(!show){el.style.opacity=0;return}
  const p=proj(obj);el.style.opacity=p.ok?1:0;el.style.transform=`translate(${p.x+dx}px,${p.y+dy}px) translate(-50%,-50%)`;
}
const pulse=new THREE.Sprite(new THREE.SpriteMaterial({map:RING,color:'#3ee0ff',transparent:true,blending:THREE.AdditiveBlending,depthWrite:false,depthTest:false}));pulse.renderOrder=9;scene.add(pulse);
const pulseG=new THREE.Sprite(new THREE.SpriteMaterial({map:GLOW,color:'#3ee0ff',transparent:true,blending:THREE.AdditiveBlending,depthWrite:false,depthTest:false,opacity:.6}));pulseG.renderOrder=9;scene.add(pulseG);
const LV={ok:'#3ee0ff',warn:'#ffb648',bad:'#ff3355'};
const tgt=V();

/* ---------- camera ---------- */
const FOCUS={R:{t:[0,.6,0],p:[-1.6,1.0,5.5]},L:{t:[0,.6,0],p:[1.6,1.0,5.5]},B:{t:[0,.6,0],p:[.8,1.0,5.7]}};
EX.cam={camera,controls};
let anim=null;
function focus(v){const f=FOCUS[v];anim={t0:performance.now(),fp:camera.position.clone(),ft:controls.target.clone(),tp:V(...f.p),tt:V(...f.t)}}
camera.position.set(...FOCUS.R.p);controls.target.set(...FOCUS.R.t);
on('ex-view',e=>focus(e.detail));
function resize(){
  const w=host.clientWidth,h=host.clientHeight;if(!w||!h)return;
  renderer.setSize(w,h,false);composer.setSize(w,h);
  // shift the body left so the AI panel on the right never covers it
  const k=document.body.classList.contains('present')?1.3:(w<520?1.5:1.38);
  camera.aspect=w*k/h;camera.setViewOffset(w*k,h,w*(k-1),0,w,h);camera.zoom=document.body.classList.contains('present')?1.15:1;camera.updateProjectionMatrix();
}
const ro=new ResizeObserver(resize);ro.observe(host);offs.push(()=>ro.disconnect());resize();
on('ex-present',()=>setTimeout(resize,50));

/* ---------- load ---------- */
let rig=null;
(async()=>{
  const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  for(const u of MODEL_URLS){if(!alive)return;try{const g=await loader.loadAsync(u);if(!alive)return;rig=buildAnatomy(g);break}catch(e){console.warn('anatomy model failed:',u,e)}}
  if(!rig)rig=buildProc();
  if(!alive)return;fb.style.display='none';EX.rig=rig;
})();

/* ---------- loop ---------- */
let last=performance.now(),fpsN=0,fpsT=last,lblT=0;
function loop(now){
  const dt=Math.min(.05,(now-last)/1000);last=now;
  const view=EX.view,time=now/1000;
  timed.forEach(u=>u.uTime.value=time);
  controls.autoRotate=EX.rotate!==false&&!anim;
  if(anim){const k=Math.min(1,(now-anim.t0)/1100),e=1-Math.pow(1-k,3);camera.position.lerpVectors(anim.fp,anim.tp,e);controls.target.lerpVectors(anim.ft,anim.tt,e);if(k>=1)anim=null}
  controls.update();
  let anyViol=false;
  if(rig){
    computePose(dt);rig.update(dt,P);updateSticks();
    for(const s of ['R','L']){placeAcc(rig,s,now);const L=EX.LEGS[s];if((view==='B'||view===s)&&now<L.violUntil)anyViol=true}
    HUB3.led.material.opacity=.5+.5*Math.abs(Math.sin(time*6));
    for(const j of joints){
      j.obj.getWorldPosition(j.g.position);
      let c=j.base,sc=1+.06*Math.sin(time*3+j.size*40),op=.9;
      if(j.leg){const L=EX.LEGS[j.leg],lv=L.last,viol=now<L.violUntil,focus=view==='B'||view===j.leg;
        const sp=Math.min(1,(Math.abs(lv.gx)+Math.abs(lv.gy)+Math.abs(lv.gz))/220);
        sc=1+sp*.45+.06*Math.sin(time*4);if(viol&&j.kind!=='ankle'){c=RED;sc*=1.35+.25*Math.sin(time*14)}op=focus?.95:.4}
      j.sp.material.color.copy(c);j.core.material.color.copy(c);j.sp.material.opacity=op;j.sp.scale.setScalar(j.size*sc);
    }
    // AI callout: pulse on the body part the insight talks about
    const ai=EX.ai;
    if(ai&&ai.target){rig.target(ai.target,tgt);const col=LV[ai.lv]||LV.ok;
      pulse.visible=pulseG.visible=true;pulse.position.copy(tgt);pulseG.position.copy(tgt);
      const ph=(time*1.4)%1;pulse.scale.setScalar(.08+ph*.16);pulse.material.opacity=1-ph;pulse.material.color.set(col);
      pulseG.scale.setScalar(.16+.03*Math.sin(time*6));pulseG.material.color.set(col);}
    else pulse.visible=pulseG.visible=false;
  }
  alarmRing.material.opacity+=((anyViol?.55+.35*Math.sin(time*12):0)-alarmRing.material.opacity)*.25;
  hx1.material.opacity=.4+.25*Math.sin(time*2);hx2.material.opacity=.25+.2*Math.sin(time*2+1);
  const sc=(time*.28)%1;scanRing.position.y=.03+sc*1.75;scanRing.material.opacity=.28*(1-sc);
  const pa=pg.attributes.position.array;for(let i=0;i<PN;i++){pa[i*3+1]+=pv[i]*dt;if(pa[i*3+1]>3.5)pa[i*3+1]=-.5}pg.attributes.position.needsUpdate=true;
  composer.render();

  // labels + leader line
  const upd=now-lblT>120;if(upd)lblT=now;
  let alertTxt='';
  for(const s of ['R','L']){
    const L=EX.LEGS[s],lv=L.last,show=!!rig&&(view==='B'||view===s),T=LBL[s],viol=now<L.violUntil;
    if(rig){place(T.hip,rig.legs[s].hip,0,-18,show);place(T.board,ACC[s].board,0,20,show)}
    if(viol&&show)alertTxt+=`<div>⚠ ${s==='R'?'RIGHT':'LEFT'} LEG · ${Math.round(L.violPeak)}° &gt; limit ${L.limit}°</div>`;
    if(upd){
      T.hip.innerHTML=`<b>${s} hip</b> ${Math.round(lv.a3)}°`;T.hip.classList.toggle('over',viol);
      const pct=Math.round(Math.max(0,Math.min(100,(L.bat-3.3)/.9*100)));
      T.board.innerHTML=`<b>BOARD ${s}</b> ${pct}%${lv.dig>.5?' · EMG':''}`;T.board.classList.toggle('emg-on',lv.dig>.5);
    }
  }
  if(rig)place(hubL,HUB3.g,0,-16,true);if(upd)hubL.innerHTML='<b>HUB</b> ESP32';
  if(upd){alertEl.innerHTML=alertTxt;alertEl.classList.toggle('show',!!alertTxt)}
  // leader line from the active AI card to the body part
  const act=getAiActive&&getAiActive();
  if(rig&&EX.ai&&EX.ai.target&&act&&act.offsetParent){
    const cr=card.getBoundingClientRect(),ar=act.getBoundingClientRect(),p=proj(tgt);
    const ex=ar.left-cr.left,ey=ar.top-cr.top+22,col=LV[EX.ai.lv]||LV.ok,kx=Math.min(ex-14,p.x+40);
    aiSvg.innerHTML=p.ok?`<path d="M${p.x},${p.y} C${p.x+70},${p.y} ${ex-70},${ey} ${ex},${ey}" fill="none" stroke="${col}" stroke-width="1.5" stroke-dasharray="5 4" opacity=".9"/><circle cx="${p.x}" cy="${p.y}" r="7" fill="none" stroke="${col}" opacity=".6"/><circle cx="${p.x}" cy="${p.y}" r="3.5" fill="${col}"/><circle cx="${ex}" cy="${ey}" r="2.5" fill="${col}"/>`:'';
  }else aiSvg.innerHTML='';
  fpsN++;if(now-fpsT>1000){if(fpsEl)fpsEl.textContent=fpsN+' fps';fpsN=0;fpsT=now}
  if(alive)raf=requestAnimationFrame(loop);
}
raf=requestAnimationFrame(loop);

return {dispose(){alive=false;cancelAnimationFrame(raf);offs.forEach(f=>f());try{controls.dispose();composer.dispose?.();renderer.dispose();renderer.domElement.remove()}catch(e){}lblHost.innerHTML=''}};
}
