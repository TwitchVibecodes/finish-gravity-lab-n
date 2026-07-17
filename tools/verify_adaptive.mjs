// Re-test failures with distance-adaptive RK4 step size.
import { readFileSync } from 'fs';

function accel(pos, m) {
  const n = m.length, a = Array.from({length:n},()=>[0,0]);
  for (let i=0;i<n;i++) for (let j=i+1;j<n;j++) {
    const dx=pos[j][0]-pos[i][0], dy=pos[j][1]-pos[i][1];
    const r2=dx*dx+dy*dy, r=Math.sqrt(r2), f=1/(r2*r);
    a[i][0]+=f*m[j]*dx; a[i][1]+=f*m[j]*dy;
    a[j][0]-=f*m[i]*dx; a[j][1]-=f*m[i]*dy;
  }
  return a;
}
function minDist(pos){
  let d=Infinity;
  for(let i=0;i<pos.length;i++)for(let j=i+1;j<pos.length;j++)
    d=Math.min(d,Math.hypot(pos[j][0]-pos[i][0],pos[j][1]-pos[i][1]));
  return d;
}
function energy(pos,vel,m){
  let E=0;
  for(let i=0;i<m.length;i++){
    E+=0.5*m[i]*(vel[i][0]**2+vel[i][1]**2);
    for(let j=i+1;j<m.length;j++)
      E-=m[i]*m[j]/Math.hypot(pos[j][0]-pos[i][0],pos[j][1]-pos[i][1]);
  }
  return E;
}
function rk4(pos,vel,m,dt){
  const clone=s=>s.map(v=>[v[0],v[1]]);
  const add=(s,d,h)=>s.map((r,i)=>[r[0]+h*d[i][0],r[1]+h*d[i][1]]);
  const k1p=clone(vel),k1v=accel(pos,m);
  const k2p=add(vel,k1v,dt/2),k2v=accel(add(pos,k1p,dt/2),m);
  const k3p=add(vel,k2v,dt/2),k3v=accel(add(pos,k2p,dt/2),m);
  const k4p=add(vel,k3v,dt),k4v=accel(add(pos,k3p,dt),m);
  return [
    pos.map((r,i)=>[r[0]+dt/6*(k1p[i][0]+2*k2p[i][0]+2*k3p[i][0]+k4p[i][0]),
                    r[1]+dt/6*(k1p[i][1]+2*k2p[i][1]+2*k3p[i][1]+k4p[i][1])]),
    vel.map((r,i)=>[r[0]+dt/6*(k1v[i][0]+2*k2v[i][0]+2*k3v[i][0]+k4v[i][0]),
                    r[1]+dt/6*(k1v[i][1]+2*k2v[i][1]+2*k3v[i][1]+k4v[i][1])]),
  ];
}
function verify(name,p1,p2,T){
  const pos0=[[-1,0],[1,0],[0,0]];
  const vel0=[[p1,p2],[p1,p2],[-2*p1,-2*p2]];
  let pos=pos0.map(r=>[...r]), vel=vel0.map(r=>[...r]);
  const E0=energy(pos,vel,[1,1,1]);
  let t=0;
  while(t<T){
    const d=minDist(pos);
    let dt=Math.min(2e-5*d*d, 1e-5, T-t); // shrink hard near encounters
    dt=Math.max(dt,1e-9);
    [pos,vel]=rk4(pos,vel,[1,1,1],dt);
    t+=dt;
  }
  const E1=energy(pos,vel,[1,1,1]);
  let maxD=0;
  for(let i=0;i<3;i++) maxD=Math.max(maxD,Math.hypot(pos[i][0]-pos0[i][0],pos[i][1]-pos0[i][1]));
  const dE=Math.abs((E1-E0)/E0);
  const ok=maxD<0.05&&dE<1e-5;
  console.log(`${ok?'PASS':'FAIL'}  ${name.padEnd(16)} returnErr=${maxD.toExponential(2)}  dE/E=${dE.toExponential(2)}`);
}
verify('butterfly-I',0.30689,0.12551,6.2356);
verify('butterfly-II',0.39295,0.09758,7.0039);
verify('bumblebee',0.18428,0.58719,63.5345);
verify('butterfly-III',0.40592,0.23016,13.8658);
verify('dragonfly',0.08058,0.58884,21.2710);
verify('yarn',0.55906,0.34919,55.5018);
verify('yin-yang-Ia',0.51394,0.30474,17.3284);
verify('yin-yang-IIa',0.41682,0.33033,54.2076);
