// Simulate the app's actual integrator: velocity Verlet with adaptive
// substeps (substep h shrinks with min pairwise distance), capped per frame.
// Check: does figure-8 / yarn / moth survive several periods visually intact?
function accel(pos,m,soft2){
  const n=m.length,a=Array.from({length:n},()=>[0,0]);
  for(let i=0;i<n;i++)for(let j=i+1;j<n;j++){
    const dx=pos[j][0]-pos[i][0],dy=pos[j][1]-pos[i][1];
    const r2=dx*dx+dy*dy+soft2,r=Math.sqrt(r2),f=1/(r2*r);
    a[i][0]+=f*m[j]*dx;a[i][1]+=f*m[j]*dy;
    a[j][0]-=f*m[i]*dx;a[j][1]-=f*m[i]*dy;
  }
  return a;
}
function minDist(pos){let d=Infinity;
  for(let i=0;i<pos.length;i++)for(let j=i+1;j<pos.length;j++)
    d=Math.min(d,Math.hypot(pos[j][0]-pos[i][0],pos[j][1]-pos[i][1]));
  return d;}
function energy(pos,vel,m){let E=0;
  for(let i=0;i<m.length;i++){E+=0.5*m[i]*(vel[i][0]**2+vel[i][1]**2);
    for(let j=i+1;j<m.length;j++)E-=m[i]*m[j]/Math.hypot(pos[j][0]-pos[i][0],pos[j][1]-pos[i][1]);}
  return E;}

// One rendered frame advances sim time by dtFrame, split adaptively.
function frame(pos,vel,m,dtFrame,acc){
  let t=0,steps=0;
  const MAXSUB=4000;
  while(t<dtFrame&&steps<MAXSUB){
    const d=minDist(pos);
    let h=Math.min(dtFrame-t, 0.004, 0.02*d*Math.sqrt(d));
    h=Math.max(h,dtFrame/MAXSUB);
    // velocity Verlet
    for(let i=0;i<m.length;i++){
      vel[i][0]+=0.5*h*acc[i][0];vel[i][1]+=0.5*h*acc[i][1];
      pos[i][0]+=h*vel[i][0];pos[i][1]+=h*vel[i][1];
    }
    const a2=accel(pos,m,0);
    for(let i=0;i<m.length;i++){
      vel[i][0]+=0.5*h*a2[i][0];vel[i][1]+=0.5*h*a2[i][1];
    }
    acc=a2;t+=h;steps++;
  }
  return [acc,steps];
}

function test(name,pos0,vel0,T,periods){
  const m=[1,1,1];
  const pos=pos0.map(r=>[...r]),vel=vel0.map(r=>[...r]);
  let acc=accel(pos,m,0);
  const E0=energy(pos,vel,m);
  const dtFrame=1/60*0.4; // speed 0.4 sim-units per real second... actually per frame
  let totalSteps=0,maxSteps=0,frames=0;
  const target=T*periods;
  let t=0;
  while(t<target){
    const adv=Math.min(dtFrame,target-t);
    let s;[acc,s]=frame(pos,vel,m,adv,acc);
    t+=adv;totalSteps+=s;maxSteps=Math.max(maxSteps,s);frames++;
  }
  const E1=energy(pos,vel,m);
  let maxD=0;
  for(let i=0;i<3;i++)maxD=Math.max(maxD,Math.hypot(pos[i][0]-pos0[i][0],pos[i][1]-pos0[i][1]));
  console.log(`${name.padEnd(12)} ${periods}T: returnErr=${maxD.toExponential(2)} dE/E=${Math.abs((E1-E0)/E0).toExponential(2)} avgSub/frame=${(totalSteps/frames).toFixed(1)} maxSub=${maxSteps}`);
}

const f8x=[0.97000436,-0.24308753],f8v=[-0.93240737,-0.86473146];
test('figure-8',[f8x,[-f8x[0],-f8x[1]],[0,0]],
  [[-f8v[0]/2,-f8v[1]/2],[-f8v[0]/2,-f8v[1]/2],f8v],6.32591398,10);
const sd=(p1,p2)=>[[[-1,0],[1,0],[0,0]],[[p1,p2],[p1,p2],[-2*p1,-2*p2]]];
{const [p,v]=sd(0.55906,0.34919);test('yarn',p,v,55.5018,2);}
{const [p,v]=sd(0.46444,0.39606);test('moth-I',p,v,14.8939,5);}
{const [p,v]=sd(0.30689,0.12551);test('butterfly-I',p,v,6.2356,8);}
{const [p,v]=sd(0.08058,0.58884);test('dragonfly',p,v,21.2710,3);}
