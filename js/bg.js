/* bg.js: a soft 3D toy-room behind the page. One fullscreen shader (raymarched pastel shapes),
   drawn at a capped pixel count so phones stay cool. No WebGL or reduced motion: the CSS gradient
   stays (reduced motion gets one still frame). Parallax follows the pointer and the scroll. */
(() => {
  const c = document.getElementById("bg");
  const gl = c && c.getContext("webgl", { alpha: false, antialias: false, powerPreference: "low-power" });
  if (!gl) return;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const FS = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2 R, M; uniform float T, Y;
#define K clamp(R.x/R.y,.7,1.7)   /* spread the shapes toward the screen edges on wide screens */
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
float sm(float a,float b,float k){float h=clamp(.5+.5*(b-a)/k,0.,1.);return mix(b,a,h)-k*h*(1.-h);}
vec2 U(vec2 a,vec2 b){return a.x<b.x?a:b;}
vec2 map(vec3 p){
  vec3 q=p-vec3(-3.*K,1.4+.25*sin(T*.8),-.5); q.xy*=rot(T*.3); q.yz*=rot(.9+T*.2);
  vec2 r=vec2(length(vec2(length(q.xz)-.9,q.y))-.38,1.);                       // donut
  r=U(r,vec2(length(p-vec3(3.2*K,.9+.3*sin(T*.7+1.),-1.5))-1.15,2.));            // bubble
  q=p-vec3(-2.4*K,-2.2+.2*sin(T+2.),.3); q.xz*=rot(T*.4); q.xy*=rot(.5);
  vec3 a=abs(q)-.55; r=U(r,vec2(length(max(a,0.))+min(max(a.x,max(a.y,a.z)),0.)-.18,3.)); // soft cube
  q=p-vec3(2.6*K,-2.1+.25*sin(T*.9+3.),0.); q.xy*=rot(.7+.2*sin(T*.5)); q.y-=clamp(q.y,-.6,.6);
  r=U(r,vec2(length(q)-.42,4.));                                                // pill
  vec3 c=p-vec3(.2,3.1+.15*sin(T*.6),-2.);
  return U(r,vec2(sm(sm(length(c)-.8,length(c-vec3(.9,-.15,0.))-.6,.35),length(c+vec3(.9,.15,0.))-.55,.35),5.)); // cloud
}
void main(){
  vec2 uv=(gl_FragCoord.xy*2.-R)/R.y;
  vec3 ro=vec3(M.x*.7,Y+M.y*.5,7.5),f=normalize(vec3(M.x*.2,Y,0.)-ro),r=normalize(cross(f,vec3(0,1,0))),u=cross(r,f);
  vec3 rd=normalize(f*1.8+r*uv.x+u*uv.y);
  vec3 col=mix(vec3(1.,.85,.9),vec3(.72,.89,1.),smoothstep(-1.,1.,uv.y));
  float t=0.,id=0.;
  for(int i=0;i<30;i++){vec2 h=map(ro+rd*t);if(h.x<.004){id=h.y;break;}t+=h.x;if(t>16.)break;}
  if(id>0.){
    vec3 p=ro+rd*t;vec2 e=vec2(.01,0);
    vec3 n=normalize(vec3(map(p+e.xyy).x-map(p-e.xyy).x,map(p+e.yxy).x-map(p-e.yxy).x,map(p+e.yyx).x-map(p-e.yyx).x));
    vec3 b=id<1.5?vec3(1.,.56,.69):id<2.5?vec3(.49,.77,1.):id<3.5?vec3(1.,.85,.42):id<4.5?vec3(.66,.94,.81):vec3(1.,.98,.96);
    vec3 l=normalize(vec3(-.5,.8,.6));float d=dot(n,l)*.5+.5;
    float ao=clamp(map(p+n*.35).x/.35,0.,1.),rim=pow(1.-max(dot(n,-rd),0.),3.);
    col=b*(.62+.5*d*d)*(.7+.3*ao)+rim*.35+pow(max(dot(reflect(rd,n),l),0.),24.)*.35;
  }
  gl_FragColor=vec4(col,1.);
}`;
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const pr = gl.createProgram();
  gl.attachShader(pr, sh(gl.VERTEX_SHADER, "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}"));
  gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return;      // keep the CSS gradient
  gl.useProgram(pr);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const u = (n) => gl.getUniformLocation(pr, n);
  const uR = u("R"), uT = u("T"), uM = u("M"), uY = u("Y");
  let mx = 0, my = 0, tx = 0, ty = 0, ly = 1.2, last = 0;

  function size() {                                             // pixel budget: 500k on desktop, 200k on touch screens
    const k = Math.min(1, Math.sqrt((matchMedia("(pointer: fine)").matches ? 5e5 : 2e5) / (innerWidth * innerHeight)));
    c.width = Math.max(2, innerWidth * k | 0); c.height = Math.max(2, innerHeight * k | 0);
    gl.viewport(0, 0, c.width, c.height); gl.uniform2f(uR, c.width, c.height);
  }
  function draw(now) {
    const k = scrollY / Math.max(1, document.documentElement.scrollHeight - innerHeight);
    mx += (tx - mx) * .06; my += (ty - my) * .06; ly += (1.2 - 2.4 * k - ly) * .08;
    gl.uniform1f(uT, still ? 0 : now / 1000); gl.uniform2f(uM, mx, my); gl.uniform1f(uY, ly);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  function loop(now) {
    if (!document.hidden && now - last > 32) { last = now; draw(now); }   // ~30fps
    requestAnimationFrame(loop);
  }
  size(); addEventListener("resize", () => { size(); if (still) draw(0); });
  if (still) return draw(0);
  addEventListener("pointermove", (e) => { tx = e.clientX / innerWidth * 2 - 1; ty = 1 - e.clientY / innerHeight * 2; }, { passive: true });
  requestAnimationFrame(loop);
})();
