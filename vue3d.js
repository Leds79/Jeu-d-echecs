/* Vue libre : l'échiquier et les pièces en trois dimensions, dessinés en direct (WebGL 2).
   La page garde la partie et les règles ; ce fichier ne fait que montrer. Unité : une case. Repère de la pièce où l'on joue :
   x vers la droite, y vers le fond, z vers le haut, centre de l'échiquier à l'origine, dessus du plateau à z = 0. */
const Vue3D = (() => {
const RAD = Math.PI / 180, SOLEIL = norme([-1, .55, 1.35]), DEMI = 4.44, EPAIS = .30, INV = 1 / 17;
function norme(v) { const l = Math.hypot(...v); return v.map(x => x / l); }
const borne = (x, a, b) => Math.max(a, Math.min(b, x)), doux = x => (x = borne(x, 0, 1), x * x * (3 - 2 * x));

/* ---------- Programmes ---------- */
const TETE = `#version 300 es
precision highp float; precision highp int; precision highp sampler3D; precision highp usampler2D;
const float PI=3.14159265;
const vec3 L=vec3(${SOLEIL.map(x => x.toFixed(6))});                 // direction du soleil
`;
const MARGES = `
uniform vec2 uToile;uniform vec4 uMarges;uniform float uPuissance;                // la scène se fond dans la page sur les bords de la toile
float bord(){vec2 p=gl_FragCoord.xy,q=uToile-p;vec4 d=mix(vec4(1.),smoothstep(0.,1.,vec4(p.x,q.x,p.y,q.y)/max(uMarges,1.)),step(.5,uMarges));return pow(d.x*d.y*d.z*d.w,uPuissance);}
`;
const BRUIT = `
uniform sampler3D uBruit; uniform float uGerme;
float br(vec3 p){return texture(uBruit,p/32.).r;}
float grille(vec2 c){return fract(52.9829189*fract(dot(c+5.588238*uGerme,vec2(.06711056,.00583715))));}
`;
// Ombre du soleil, plus floue à mesure que l'obstacle s'éloigne (le soleil a une largeur de 9 degrés)
const OMBRE = `
uniform sampler2D uOmbre; uniform mat4 uSoleil;
float ombre(vec3 p,vec3 N,float tour,int na,int nb){
  vec3 q=(uSoleil*vec4(p,1.)).xyz*.5+.5; if(abs(q.x-.5)>.499||abs(q.y-.5)>.499)return 1.;
  vec3 t=mat3(uSoleil)*N;vec2 g=clamp(t.xy/max(-t.z,.02)*.680625,-2.5,2.5);          // pente du plan qui reçoit l'ombre
  float s=0.,n=0.; const float ech=${(.0787 * 16 / 13.2).toFixed(5)};              // demi-largeur du soleil, en carte par unité de profondeur
  for(int i=0;i<na;i++){float r=sqrt((float(i)+.5)/float(na)),a=float(i)*2.39996+tour;vec2 k=r*.016*vec2(cos(a),sin(a));float z=texture(uOmbre,q.xy+k).r;if(z<q.z+dot(g,k)-.0012){s+=z-dot(g,k);n+=1.;}}
  if(n<.5)return 1.;
  float w=clamp((q.z-s/n)*ech,.0009,.03),o=0.;
  for(int i=0;i<nb;i++){float r=sqrt((float(i)+.5)/float(nb)),a=float(i)*2.39996+tour;vec2 k=r*w*vec2(cos(a),sin(a));o+=step(q.z+dot(g,k)-.0009,texture(uOmbre,q.xy+k).r);}
  return o/float(nb);
}`;
const TONS = `
vec3 lin(vec3 c){return mix(pow((c+.055)/1.055,vec3(2.4)),c/12.92,step(c,vec3(.04045)));}
vec3 srvb(vec3 c){return mix(1.055*pow(max(c,1e-6),vec3(1./2.4))-.055,c*12.92,step(c,vec3(.0031308)));}
vec3 ton(vec3 x){return srvb(mix(1.-.5*exp(1.-2.*x),x,step(x,vec3(.5))));}
vec3 noton(vec3 y){y=lin(y);return mix(.5-.5*log(max(2.*(1.-y),1e-3)),y,step(y,vec3(.5)));}
`;
// Ce que renvoie le vernis : ciel, fenêtre à gauche, plateau
const DECOR = `
const vec3 FW=vec3(-13.,2.,9.); const vec3 FN=normalize(FW);
vec3 ciel(float z){z=max(z,0.);return .4435*(z<.45?mix(vec3(.16,.13,.11),vec3(.42,.43,.47),z/.45):mix(vec3(.42,.43,.47),vec3(1.,.98,.95),(z-.45)/.55));}
float bande(float x,float h,float s){return .5*(tanh(1.3*(x+h)/s)-tanh(1.3*(x-h)/s));}
float fenetre(vec3 r,float rug){float d=dot(r,FN);if(d<.2)return 0.;vec3 q=r/d-FN;vec3 X=normalize(cross(vec3(0,0,1),FN)),Y=cross(FN,X);float s=.02+rug*rug*2.2;return bande(dot(q,X),.165,s)*bande(dot(q,Y),.285,s);}
float brillance(vec3 n,vec3 v,float a){vec3 h=normalize(v+L);float c=dot(n,h),k=c*c*(a*a-1.)+1.;return a*a/(PI*k*k);}
`;

const SOMMET_PIECE = TETE + `
layout(location=0)in vec3 aP;layout(location=1)in vec4 aN;layout(location=2)in vec2 aL;
uniform mat4 uVue;uniform mat3 uTour;uniform vec3 uPose;
out vec3 vP,vN,vO;out vec2 vL;
void main(){vO=aP*2.;vec3 p=uTour*vO+uPose;vP=p;vN=uTour*aN.xyz;vL=aL;gl_Position=uVue*vec4(p,1.);}`;
const PIECE = TETE + MARGES + BRUIT + OMBRE + TONS + DECOR + `
in vec3 vP,vN,vO;in vec2 vL;out vec4 o;
uniform int uFin;uniform vec3 uOeil,uTeinte,uGrain;uniform float uInv,uVernis,uRug,uVoile,uLeve,uReflet,uContraste;
uniform sampler2D uPlateau,uLueur;uniform float uEt;uniform vec3 uSolMoyen;uniform vec2 uSpin;
void main(){
  if(uVoile<1.&&grille(gl_FragCoord.xy)>uVoile)discard;
  vec3 N=normalize(vN),V=normalize(uOeil-vP*uInv);float nv=max(dot(N,V),.001);
  // bois : cernes et fil
  vec3 q=vO+uGrain;float n1=br(q*vec3(1.6,1.6,.35)*1.7)*.65+br(q*vec3(1.6,1.6,.35)*3.4+7.)*.35;
  float r=length(q.xy+vec2(.9,.6))+n1*.55,ce=pow(.5+.5*sin(46.*r),1.6);
  float n2=br(q*vec3(66.,66.,3.2))*.6+br(q*vec3(130.,130.,6.4)+3.)*.4;
  float f=ce*.26+(n2-.5)*.95+.33;
  vec3 alb=uTeinte*(1.+uContraste*(.40-f));
  float nl=dot(N,L),tr=grille(gl_FragCoord.xy)*6.2832,S=nl>.0?ombre(vP+N*.022,N,tr,uReflet>.5?4:uFin*5,uReflet>.5?6:uFin*9):0.;S*=smoothstep(0.,.12,nl);
  float base=smoothstep(0.,.5,uLeve);
  float a=mix(vL.x,max(vL.x,.55),base*.5);
  float fe=max(dot(N,FN)*.85+.15,0.);
  vec3 E=.825*vec3(1.,.94,.86)*max(nl,0.)*S+.635*a*mix(vec3(.93,.97,1.06),vec3(1.),a)+.17*fe*mix(.35,1.,a)+1.02*uSolMoyen*vL.y;
  E+=max(0.,.62-a-vL.y)*.30*uTeinte;                                // creux : lumière rendue par la pièce elle-même
  float d=dot(E,vec3(.25,.6,.15));
  vec3 c=pow(alb,vec3(1.+.45*(1.-min(1.,d))))*d*vec3(1.04,1.,.955);
  // vernis
  vec3 R=reflect(-V,N);float F=.04+.96*pow(1.-nv,5.),occ=clamp(pow(nv+a,exp2(-16.*uRug-1.))-1.+a,0.,1.);occ=mix(occ,1.,.25);
  vec3 env=ciel(R.z)*occ+2.5*vec3(1.,.97,.93)*fenetre(R,uRug)*smoothstep(.08,.5,a);
  if(R.z<.12){                                                      // le plateau se reflète dans le vernis
    float t=vP.z/max(-R.z,.02);vec2 h=vP.xy+R.xy*t;h=mat2(uSpin.x,-uSpin.y,uSpin.y,uSpin.x)*h;vec3 s=vec3(.05,.03,.025);
    if(max(abs(h.x),abs(h.y))<4.4){vec2 lu=textureLod(uLueur,(vP.xy+R.xy*t)/(2.*uEt)+.5,2.).rg;s=noton(textureLod(uPlateau,vec2((h.x+4.44)/8.88,(.006+(4.44-h.y)*.8660254)/7.8463),clamp(2.5+log2(1.+t*3.),0.,6.)).rgb)*uSolTeinte()*(.35*lu.g+.65*lu.r);}
    env=mix(s*mix(.45,1.,smoothstep(0.,.25,vL.y+vP.z*.6)),env,smoothstep(-.10,.12,R.z));
  }
  vec3 sp=env*F*uVernis;
  float al=uRug*uRug;sp+=S*vec3(1.,.94,.86)*(.36*brillance(N,V,al+.045)*uVernis+.10*brillance(N,V,.13))*F*3.1;
  o=vec4(ton(c+sp),1.)*bord();if(uReflet>.5)o.a=.25+.75*clamp(vP.z/2.,0.,1.);
}`;

const SOMMET_PLAN = TETE + `layout(location=0)in vec3 aP;uniform mat4 uVue;out vec3 vP;void main(){vP=aP;gl_Position=uVue*vec4(aP,1.);}`;
const SOL = `uniform vec3 uCases[3];uniform float uTeint;`;       // cadre, cases claires, cases foncées : employées avec l'image neutre du grain
const PLATEAU = TETE + MARGES + BRUIT + TONS + DECOR + SOL + `
in vec3 vP;out vec4 o;
uniform sampler2D uPlateau,uLueur,uGlyphes,uMiroirs;uniform usampler2D uMarques;
uniform vec3 uOeil,uEclat,uOr,uCoord;uniform float uInv,uVoirCoord,uPair,uEt;uniform vec2 uSpin,uQuart,uEcran;
vec4 trait(vec4 f,vec3 c,float a){return vec4(mix(f.rgb,c,a),1.);}
void main(){
  vec2 b=mat2(uSpin.x,-uSpin.y,uSpin.y,uSpin.x)*vP.xy;             // repère du plateau, qui peut tourner sur la table
  vec2 uv=vec2((b.x+4.44)/8.88,(.006+(4.44-b.y)*.8660254)/7.8463);
  vec3 T=texture(uPlateau,uv).rgb;
  if(uTeint>.5){
    vec2 p=b+4.,w=max(fwidth(p),1e-4)*.8,i=2.*(abs(fract((p-.5*w)*.5)-.5)-abs(fract((p+.5*w)*.5)-.5))/w;float da=.5+.5*i.x*i.y;
    float m=max(abs(b.x),abs(b.y)),e=fwidth(m)*.7+1e-4;vec3 k=mix(uCases[1],uCases[2],da);k=mix(k,uCases[1],smoothstep(4.-e,4.+e,m));k=mix(k,uCases[0],smoothstep(4.035-e,4.035+e,m));T*=k;
  }
  // de près, le fil du bois se précise au lieu de devenir flou
  float pres=1.-smoothstep(.0016,.0052,fwidth(b.x)+fwidth(b.y));
  if(pres>0.){bool cote=max(abs(b.x),abs(b.y))>4.035&&abs(b.y)>abs(b.x);vec2 g=cote?b.yx:b;float n=br(vec3(g.x*110.,g.y*4.,floor(b.x)*3.1+floor(b.y)*7.7))*.6+br(vec3(g.x*240.,g.y*9.,3.))*.4;T*=1.+pres*.30*(n-.5);}
  float t=(vP.x*.883-vP.y*.8660254*.469)/11.52+.5;                  // la lumière décroît de gauche à droite
  T=t<.42?mix(T,vec3(1.,.93,.80),mix(.17,.13,uTeint)*(1.-t/.42)):mix(T,vec3(.09,.025,.01),.2*(t-.42)/.58);
  vec4 K=vec4(T,1.);
  float px=.75*(fwidth(b.x)+fwidth(b.y));
  if(max(abs(b.x),abs(b.y))<4.){                                     // marques peintes sur les cases
    ivec2 c=ivec2(floor(b+4.));uvec4 q=texelFetch(uMarques,c,0);vec2 l=fract(b+4.)-.5;float bord=max(abs(l.x),abs(l.y)),R=length(l);
    if(q.r==1u)K=trait(K,uEclat,.36);if(q.r==2u)K=trait(K,vec3(.769,.176,.110),.58);if(q.r==3u)K=trait(K,vec3(.812,.373,.055),.58);if(q.r==4u)K=trait(K,vec3(.659,.455,0.),.58);
    if((q.b&2u)>0u){K=trait(K,vec3(.122,.604,.376),.35);K=trait(K,vec3(.122,.604,.376),smoothstep(.42-px,.42+px,bord));}
    if((q.b&1u)>0u){float z=R/.52;K=trait(K,vec3(.886,.086,.039),z<.55?mix(.95,.62,z/.55):.62*max(0.,1.-(z-.55)/.45));}
    if((q.g&1u)>0u)K=trait(K,uEclat,.62);
    if((q.g&4u)>0u){K=trait(K,vec3(.12,.02,0.),.55*(1.-smoothstep(.13,.185,length(l+vec2(-.006,.012)))));K=trait(K,vec3(1.,.953,.851),1.-smoothstep(.15-px,.15+px,R));}
    if((q.g&8u)>0u){float z=abs(R-.4375);K=trait(K,vec3(.12,.02,0.),.5*(1.-smoothstep(.03,.065,z)));K=trait(K,vec3(1.,.953,.851),1.-smoothstep(.0375-px,.0375+px,z));}
    if((q.g&2u)>0u)K=trait(K,vec3(1.,.94,.80),.95*smoothstep(.43-px,.43+px,bord));
    if((q.b&4u)>0u)K=trait(K,uOr,smoothstep(.44-px,.44+px,bord));
  }else if(uVoirCoord>0.){                                          // lettres et chiffres, toujours du côté du joueur
    vec2 p=mat2(uQuart.x,-uQuart.y,uQuart.y,uQuart.x)*vP.xy;int g=-1;vec2 l;ivec2 c=ivec2(clamp(floor(b+4.),0.,7.));
    if(p.y<-4.04&&abs(p.x)<4.){l=vec2(fract(p.x+4.)-.5,p.y+4.235);g=uPair>.5?c.x:8+c.y;}
    else if(p.x<-4.04&&abs(p.y)<4.){l=vec2(p.x+4.235,fract(p.y+4.)-.5);g=uPair>.5?8+c.y:c.x;}
    if(g>=0&&max(abs(l.x),abs(l.y))<.19){vec2 z=vec2((float(g)+.5+l.x/.4)/16.,.5-l.y/.4);K=trait(K,uCoord,uVoirCoord*texture(uGlyphes,z).r);}
  }
  vec2 lu=texture(uLueur,vP.xy/(2.*uEt)+.5).rg;
  vec3 V=normalize(uOeil-vP*uInv),c=noton(K.rgb)*(.655*vec3(1.02,1.,.97)*lu.r+.345*vec3(1.07,.985,.88)*lu.g);
  // vernis satiné : fenêtre, ciel rasant, pièces en miroir
  float F=.04+.96*pow(1.-max(V.z,.001),5.);vec3 R=vec3(-V.xy,V.z);
  float gr=br(vec3(b.x*60.,b.y*3.,1.))-.5;R=normalize(R+vec3(gr*.03,gr*.01,0.));
  vec3 env=ciel(R.z)*.9+2.3*vec3(1.,.97,.93)*fenetre(R,.34);
  float tr=grille(gl_FragCoord.xy)*6.2832;vec2 e=gl_FragCoord.xy/uEcran;float h=texture(uMiroirs,e).a;vec3 mi=vec3(0.);float ma=0.;
  for(int i=0;i<8;i++){float r=sqrt((float(i)+.5)/8.),a=float(i)*2.39996+tr;vec2 k=r*vec2(cos(a),sin(a))*(.0022+.010*max(h-.25,0.))*vec2(uEcran.y/uEcran.x,1.);vec4 s=texture(uMiroirs,e+k);mi+=lin(s.rgb)*step(.1,s.a);ma+=step(.1,s.a);}
  env=mix(env*mix(.55,1.,lu.g),mi/max(ma,1.),ma/8.);
  c+=env*max(F-.0385,0.)*1.05;
  o=vec4(ton(c),1.)*bord();
}`;
const CHANT = TETE + MARGES + BRUIT + TONS + DECOR + `
in vec3 vP;out vec4 o;uniform vec3 uN,uCadre,uOeil;uniform float uInv;uniform vec2 uSpin;
void main(){
  vec2 b=mat2(uSpin.x,-uSpin.y,uSpin.y,uSpin.x)*vP.xy;float s=abs(uN.x*uSpin.x+uN.y*uSpin.y)>.7?b.y:b.x;
  float n=br(vec3(s*2.6,vP.z*46.,uN.x*3.+uN.y*5.))*.7+br(vec3(s*5.,vP.z*110.,2.))*.3;
  float E=.80*max(dot(uN,L),0.)+.095+.10*max(dot(uN,FN),0.);E*=mix(.42,1.,smoothstep(-.30,-.05,vP.z));
  vec3 V=normalize(uOeil-vP*uInv),c=lin(uCadre)*(1.+.7*(n-.5))*E;
  c+=(ciel(reflect(-V,uN).z)*.8+1.6*fenetre(reflect(-V,uN),.4))*(.04+.96*pow(1.-max(dot(uN,V),0.),5.))*.4;
  float ar=smoothstep(-.022,-.004,vP.z);c=mix(c,c*1.5+.035,ar);o=vec4(ton(c),1.)*bord();
}`;
const TABLE = TETE + MARGES + BRUIT + OMBRE + `
in vec3 vP;out vec4 o;uniform int uFin;uniform vec3 uOm;uniform vec2 uSpin;
void main(){
  vec2 b=abs(mat2(uSpin.x,-uSpin.y,uSpin.y,uSpin.x)*vP.xy)-4.44;float d=length(max(b,0.))+min(max(b.x,b.y),0.);
  float S=ombre(vP+vec3(0,0,.004),vec3(0,0,1),grille(gl_FragCoord.xy)*6.2832,uFin*4,uFin*7),A=d>0.?.5*(1.-d/sqrt(d*d+.09)):.5;
  float a=1.-(.60*S+.40)*(1.-1.25*A);a*=1.-smoothstep(6.5,9.,length(vP.xy));o=vec4(uOm*a,a)*.92*bord();
}`;
const CARRE = TETE + `layout(location=0)in vec3 aP;uniform vec4 uCadre;out vec2 vU;void main(){vU=aP.xy;gl_Position=vec4(aP.xy*uCadre.zw+uCadre.xy,0.,1.);}`;
const LUEUR = TETE + OMBRE + `in vec2 vU;out vec4 o;uniform float uEt;uniform int uFin;void main(){o=vec4(ombre(vec3(vU*uEt,.004),vec3(0,0,1),0.,uFin*12,uFin*20),1.,0.,1.);}`;
const CONTACT = TETE + `in vec2 vU;out vec4 o;uniform sampler2D uContacts;uniform float uRang,uForce;void main(){float d=length(vU)*1.6;o=vec4(1.,1.-uForce*texture(uContacts,vec2((d/.05+.5)/33.,(uRang+.5)/6.)).r,1.,1.);}`;
const COPIE = TETE + `in vec2 vU;out vec4 o;uniform sampler2D uImage;uniform vec4 uFondu;void main(){vec2 u=vU*.5+.5;o=texture(uImage,u);o*=uFondu.w;}`;
const SOMMET_NOIR = TETE + `layout(location=0)in vec3 aP;uniform mat4 uSoleil;uniform mat3 uTour;uniform vec3 uPose;uniform float uEch;void main(){gl_Position=uSoleil*vec4(uTour*(aP*uEch)+uPose,1.);}`;
const NOIR = TETE + `void main(){}`;

async function creer(toile, donnees) {
  const gl = toile.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: true, powerPreference: 'default' });
  if (!gl) return null;
  const fin16 = gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'), aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  const prog = (v, f, nom) => {
    const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); gl.attachShader(p, o); p[t] = o; }
    gl.linkProgram(p); return { p, nom, u: null };
  };
  // couleur des cases lue dans les reflets : l'image neutre du grain n'a pas de couleur propre
  const avecSol = PIECE.replace('void main(){', SOL + 'vec3 uSolTeinte(){return uTeint>.5?lin(uCases[1]*.5+uCases[2]*.5):vec3(1.);}\nvoid main(){');
  const P = { piece: prog(SOMMET_PIECE, avecSol, 'pièce'), plateau: prog(SOMMET_PLAN, PLATEAU, 'plateau'), chant: prog(SOMMET_PLAN, CHANT, 'chant'), table: prog(SOMMET_PLAN, TABLE, 'table'), lueur: prog(CARRE, LUEUR, 'lueur'), contact: prog(CARRE, CONTACT, 'contact'), copie: prog(CARRE, COPIE, 'copie'), noir: prog(SOMMET_NOIR, NOIR, 'ombre') };
  const fond = gl.getExtension('KHR_parallel_shader_compile'); if (fond) for (let i = 0; i < 300 && Object.values(P).some(x => !gl.getProgramParameter(x.p, fond.COMPLETION_STATUS_KHR)) && !gl.isContextLost(); i++) await new Promise(f => setTimeout(f, 30));
  for (const k in P) {
    const x = P[k]; if (!gl.getProgramParameter(x.p, gl.LINK_STATUS)) { if (!gl.isContextLost()) console.warn('Vue 3D, ' + x.nom + ' : ' + (gl.getShaderInfoLog(x.p[gl.VERTEX_SHADER]) || '') + (gl.getShaderInfoLog(x.p[gl.FRAGMENT_SHADER]) || '') + gl.getProgramInfoLog(x.p)); return null; }
    x.u = {}; for (let i = gl.getProgramParameter(x.p, gl.ACTIVE_UNIFORMS); i--;) { const a = gl.getActiveUniform(x.p, i), n = a.name.replace('[0]', ''); x.u[n] = gl.getUniformLocation(x.p, a.name); }
  }
  /* Numéros des textures */
  const T = { uPlateau: 0, uMarques: 1, uGlyphes: 2, uOmbre: 3, uLueur: 4, uBruit: 5, uMiroirs: 6, uContacts: 7, uImage: 8 };
  for (const k in P) { gl.useProgram(P[k].p); for (const n in T) if (P[k].u[n]) gl.uniform1i(P[k].u[n], T[n]); }
  const tex = (n, cible = gl.TEXTURE_2D, min = gl.LINEAR, mag = gl.LINEAR, bord = gl.CLAMP_TO_EDGE) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + n); gl.bindTexture(cible, t); for (const [a, b] of [[gl.TEXTURE_MIN_FILTER, min], [gl.TEXTURE_MAG_FILTER, mag], [gl.TEXTURE_WRAP_S, bord], [gl.TEXTURE_WRAP_T, bord]]) gl.texParameteri(cible, a, b); if (cible === gl.TEXTURE_3D) gl.texParameteri(cible, gl.TEXTURE_WRAP_R, bord); return t; };
  const cadre = (...a) => { const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); for (const [x, t] of a) gl.framebufferTexture2D(gl.FRAMEBUFFER, x, gl.TEXTURE_2D, t, 0); return f; };
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  // bruit de volume, répété sans couture
  { const N = 32, d = new Uint8Array(N ** 3); let g = 7; for (let i = 0; i < d.length; i++) { g = (Math.imul(g, 1664525) + 1013904223) >>> 0; d[i] = g >>> 24; } tex(T.uBruit, gl.TEXTURE_3D, gl.LINEAR_MIPMAP_LINEAR, gl.LINEAR, gl.REPEAT); gl.texImage3D(gl.TEXTURE_3D, 0, gl.R8, N, N, N, 0, gl.RED, gl.UNSIGNED_BYTE, d); gl.generateMipmap(gl.TEXTURE_3D); }
  { const d = new Uint8Array(33 * 6); 'PNBRQK'.split('').forEach((k, i) => donnees[k].o.forEach((v, j) => d[i * 33 + j] = 255 * Math.min(1, v))); tex(T.uContacts); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 33, 6, 0, gl.RED, gl.UNSIGNED_BYTE, d); }
  const marques = new Uint8Array(256); tex(T.uMarques, gl.TEXTURE_2D, gl.NEAREST, gl.NEAREST); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8UI, 8, 8, 0, gl.RGBA_INTEGER, gl.UNSIGNED_BYTE, marques);
  const OM = 2048, LU = 1024;
  const tOmbre = tex(T.uOmbre, gl.TEXTURE_2D, gl.NEAREST, gl.NEAREST); gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, OM, OM, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null); const fOmbre = cadre([gl.DEPTH_ATTACHMENT, tOmbre]); gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE);
  const tLueur = tex(T.uLueur, gl.TEXTURE_2D, gl.LINEAR_MIPMAP_LINEAR); gl.texStorage2D(gl.TEXTURE_2D, 11, gl.RG8, LU, LU); const fLueur = cadre([gl.COLOR_ATTACHMENT0, tLueur]);
  tex(T.uPlateau, gl.TEXTURE_2D, gl.LINEAR_MIPMAP_LINEAR); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([120, 80, 50, 255])); if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
  tex(T.uGlyphes, gl.TEXTURE_2D, gl.LINEAR_MIPMAP_LINEAR); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 1, 1, 0, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array([0]));
  // images de travail, à la taille de l'écran : miroir, puis finition par accumulation
  let tMiroir, fMiroir, pMiroir, tBrut, fBrut, pBrut, tSomme, fSomme, taille = [0, 0];

  /* ---------- Formes ---------- */
  const maille = (pos, nor, lum, ind) => {
    const v = gl.createVertexArray(); gl.bindVertexArray(v);
    const n = pos.length / 3, o = new ArrayBuffer(n * 12), i16 = new Int16Array(o), u32 = new Uint32Array(o), u8 = new Uint8Array(o);
    for (let i = 0; i < n; i++) { i16.set(pos.subarray(i * 3, i * 3 + 3), i * 6); u8[i * 12 + 6] = lum[i * 2]; u8[i * 12 + 7] = lum[i * 2 + 1]; u32[i * 3 + 2] = nor[i]; }
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, o, gl.STATIC_DRAW); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ind, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.SHORT, true, 12, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.INT_2_10_10_10_REV, true, 12, 8); gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.UNSIGNED_BYTE, true, 12, 6);
    gl.bindVertexArray(null); return { v, n: ind.length };
  };
  const oct = (s, C) => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < u.length; i++) u[i] = b.charCodeAt(i); return new C(u.buffer); };
  const SEG = 60, FORMES = [null], PROFILS = [null];
  for (const k of 'PNBRQK') {
    const D = donnees[k], A = D.a, na = A.length, n0 = na * SEG, n = n0 + (D.n || 0), pos = new Int16Array(n * 3), nor = new Uint32Array(n), lum = new Uint8Array(n * 2), I = [];
    const paquet = (x, y, z) => (Math.round(x * 511) & 1023 | (Math.round(y * 511) & 1023) << 10 | (Math.round(z * 511) & 1023) << 20) >>> 0;
    A.forEach(([r, z, nr, nz, a, b], j) => { for (let i = 0; i < SEG; i++) { const t = 2 * Math.PI * i / SEG, c = Math.cos(t), s = Math.sin(t), q = j * SEG + i; pos.set([r * c, r * s, z].map(v => Math.round(v / 2 * 32767)), q * 3); nor[q] = paquet(nr * c, nr * s, nz); lum[q * 2] = a * 255; lum[q * 2 + 1] = b * 255;
      if (j) { const e = (i + 1) % SEG, p = q - SEG, p1 = (j - 1) * SEG + e, q1 = j * SEG + e; if (A[j - 1][0] > 1e-5) I.push(p, p1, q); if (r > 1e-5) I.push(p1, q1, q); } } });
    if (D.n) { pos.set(oct(D.p, Int16Array), n0 * 3); nor.set(oct(D.q, Uint32Array), n0); lum.set(oct(D.l, Uint8Array), n0 * 2); for (const i of oct(D.i, Uint16Array)) I.push(i + n0); }
    FORMES.push(maille(pos, nor, lum, new Uint16Array(I)));
    // rayon de la pièce selon la hauteur, pour savoir ce que le doigt touche
    const h = [], R = i => i * .05; for (let i = 0; i < pos.length; i += 3) { const z = Math.floor(pos[i + 2] / 32767 * 2 / .05), r = Math.hypot(pos[i], pos[i + 1]) / 32767 * 2; for (let q = Math.max(0, z); q >= Math.max(0, z - 1); q--) h[q] = Math.max(h[q] || 0, r); }
    for (let i = 0; i < h.length; i++) h[i] = h[i] || h[i - 1] || .1; PROFILS.push(h);
  }
  const quad = P3 => { const v = gl.createVertexArray(); gl.bindVertexArray(v); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(P3), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0); gl.bindVertexArray(null); return v; };
  const dessus = DEMI, qUn = quad([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), qTable = quad([-10, -10, -EPAIS, 10, -10, -EPAIS, -10, 10, -EPAIS, 10, 10, -EPAIS]);
  const boite = gl.createVertexArray(), bBoite = gl.createBuffer(); gl.bindVertexArray(boite); gl.bindBuffer(gl.ARRAY_BUFFER, bBoite); gl.bufferData(gl.ARRAY_BUFFER, 20 * 12, gl.DYNAMIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0); gl.bindVertexArray(null);
  let coins = [], normales = [];
  function tournerBoite() {                                         // dessus (4 sommets), puis quatre chants (4 chacun)
    const c = Math.cos(tour.v), s = Math.sin(tour.v), R = (x, y) => [x * c - y * s, x * s + y * c], K = [[-dessus, -dessus], [dessus, -dessus], [dessus, dessus], [-dessus, dessus]].map(p => R(...p)), o = [];
    for (const i of [0, 1, 3, 2]) o.push(...K[i], 0); normales = [];
    for (let i = 0; i < 4; i++) { const a = K[i], b = K[(i + 1) % 4]; o.push(...a, -EPAIS, ...b, -EPAIS, ...a, 0, ...b, 0); normales.push([...R(...[[0, -1], [1, 0], [0, 1], [-1, 0]][i]), 0]); }
    coins = K; gl.bindBuffer(gl.ARRAY_BUFFER, bBoite); gl.bufferSubData(gl.ARRAY_BUFFER, 0, new Float32Array(o));
  }

  /* ---------- État : pièces, plateau, caméra ---------- */
  const objets = new Map(), tour = { v: 0, a: 0, b: 0, t: 0, d: 0 };
  const cam = { az: 0, el: 60 * RAD, zoom: 1, x: 0, y: 0, k: 0 }, REPOS = { az: 0, el: 60 * RAD, zoom: 1, x: 0, y: 0 };
  let W = 0, H = 0, bords = [0, 0, 0, 0], R = { x: 0, y: 0, w: 1, h: 1 }, dpr = 1, qualite = 1, voyage = null, elan = null, surMouvement = () => {};
  let ombresVieilles = true, vieux = true, passes = 0, boucle = 0, dernier = 0, lent = 0, actif = false, coul = { blancs: [.8, .7, .5], noirs: [.1, .06, .05], cadre: '#5b362a', om: [.12, .012, 0], solMoyen: [.35, .2, .11], teint: 0, cases: new Float32Array(9), eclat: [1, .81, .33], or: [1, .82, .38], coord: [.86, .7, .48] }, voirCoord = 1;
  const PASSES = fin16 ? 26 : 0;

  // Cadrage : tout l'échiquier tient dans son rectangle, sous tous les angles ; le zoom agrandit ensuite autour du point visé
  function cadrer(c = cam) {
    const sa = Math.sin(c.az), ca = Math.cos(c.az), se = Math.sin(c.el), ce = Math.cos(c.el), e = [sa * ce, -ca * ce, se], r = [ca, sa, 0], u = [-sa * se, ca * se, ce];
    const ecart = Math.max(Math.abs(Math.sin(c.az / 2)) * 2 / .28, Math.abs(c.el - REPOS.el) / .22, Math.log2(Math.max(1, c.zoom)) / .8), inv = INV * doux(ecart);
    const proj = (x, y, z) => { const w = 1 - (e[0] * x + e[1] * y + e[2] * z) * inv; return [(r[0] * x + r[1] * y) / w, (u[0] * x + u[1] * y + u[2] * z) / w]; };
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const [x, y] of coins) for (const z of [0, -EPAIS]) { const [a, b] = proj(x, y, z); x0 = Math.min(x0, a); x1 = Math.max(x1, a); y0 = Math.min(y0, b); y1 = Math.max(y1, b); }
    const k = Math.min(R.w / (x1 - x0), R.h / (y1 - y0)) * c.zoom, hw = R.w / 2 / k, hh = R.h / 2 / k, m = .5 * (1 - 1 / c.zoom), [tx, ty] = proj(c.x, c.y, 0);
    const serrer = (t, a, b, h) => (b - a) / 2 > h ? borne(t, a + h - m, b - h + m) : (a + b) / 2;
    return { e, r, u, inv, k, zoom: c.zoom, px: serrer(tx, x0, x1, hw), py: serrer(ty, y0, y1, hh), proj, cx: R.x + R.w / 2, cy: R.y + R.h / 2 };
  }
  function matrice(C, miroir) {
    const Rz = 12, X = 2 * C.k / W, Y = 2 * C.k / H, ox = 2 * C.cx / W - 1 - X * C.px, oy = 1 - 2 * C.cy / H - Y * C.py, m = new Float32Array(16);
    for (let i = 0; i < 3; i++) { const s = i === 2 ? miroir : 1, w = -C.e[i] * C.inv; m[i * 4] = s * (X * C.r[i] + ox * w); m[i * 4 + 1] = s * (Y * C.u[i] + oy * w); m[i * 4 + 2] = s * -C.e[i] / Rz; m[i * 4 + 3] = s * w; }
    m[12] = ox; m[13] = oy; m[14] = Rz * C.inv; m[15] = 1; return m;
  }
  const projeter = (x, y, z = 0) => { const C = cadrer(), [a, b] = C.proj(x, y, z); return [C.cx + (a - C.px) * C.k - R.x, C.cy - (b - C.py) * C.k - R.y]; };   // en pixels, depuis le coin du plateau
  function rayon(px, py, C = cadrer()) {
    const sx = (px + R.x - C.cx) / C.k + C.px, sy = (C.cy - py - R.y) / C.k + C.py, o = [0, 1, 2].map(i => sx * C.r[i] + sy * C.u[i]), d = [0, 1, 2].map(i => (sx * C.r[i] + sy * C.u[i]) * C.inv - C.e[i]);
    return { o, d, a: z => { const t = (z - o[2]) / d[2]; return [o[0] + t * d[0], o[1] + t * d[1], t]; } };
  }
  function toucher(px, py, marge = 3) {                             // case sous le doigt, et pièce touchée la plus proche de l'œil
    const C = cadrer(), r = rayon(px, py, C), g = marge / C.k; let mieux = null, t0 = 1e9, zt = 0;
    for (const [pc, o] of objets) {
      if (o.sort || o.chute > .5) continue; const h = PROFILS[o.t];
      for (let i = h.length - 1; i >= 0; i--) { const z = o.z + (i + .5) * .05, [x, y, t] = r.a(z); if (Math.hypot(x - o.x, y - o.y) < h[i] + g) { if (t < t0) { t0 = t; mieux = pc; zt = z; } break; } }
    }
    const [x, y] = r.a(0); return { x, y, z: zt, piece: mieux, dehors: r.d[2] > -.02 };
  }

  /* ---------- Lumière du soleil : matrice de la carte d'ombre ---------- */
  const mSoleil = (() => { const z = SOLEIL, x = norme([z[1], -z[0], 0]).map(v => -v), y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]], s = 1 / 6.6, m = new Float32Array(16); for (let i = 0; i < 3; i++) { m[i * 4] = x[i] * s; m[i * 4 + 1] = y[i] * s; m[i * 4 + 2] = -z[i] / 8; } m[15] = 1; return m; })();
  const IDENT = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  function pose(o) {                                                // position et orientation ; un roi maté se couche
    const f = o.chute; if (!f) { if (!o.tz) return [IDENT, [o.x, o.y, o.z]]; const c = Math.cos(o.tz), s = Math.sin(o.tz); return [new Float32Array([c, s, 0, -s, c, 0, 0, 0, 1]), [o.x, o.y, o.z]]; }
    const inc = Math.atan((.418 - .246) / 1.39), p = f * (Math.PI / 2 + inc), a = o.vers, ca = Math.cos(a), sa = Math.sin(a), cp = Math.cos(p), sp = Math.sin(p), gl_ = doux(f), dx = -.46 * gl_ + (1 - gl_) * .378 * (1 - cp), z = .378 * sp * (1 - gl_) + .418 * Math.cos(inc) * gl_;
    return [new Float32Array([ca * cp, sa * cp, -sp, -sa, ca, 0, ca * sp, sa * sp, cp]), [o.x + ca * dx, o.y + sa * dx, o.z + z]];
  }

  function chuteLibre(o) {                                          // de quel côté tomber : là où il y a le plus de place, sans quitter le plateau
    let m = -22 * RAD, c0 = 1e9; for (let i = 0; i < 16; i++) {
      const a = -22 * RAD + i * Math.PI / 8, c = Math.cos(a), s = Math.sin(a), bx = o.x + c * 1.35, by = o.y + s * 1.35; let q = .012 * i + 6 * Math.max(0, Math.abs(bx) - 3.95, Math.abs(by) - 3.95);
      for (const v of objets.values()) { if (v === o || v.sort) continue; const dx = v.x - o.x, dy = v.y - o.y, t = borne(dx * c + dy * s, .1, 1.35); q += Math.max(0, .62 - Math.hypot(dx - t * c, dy - t * s)) * 5; }
      if (q < c0) { c0 = q; m = a; }
    } return m;
  }

  /* ---------- Dessin ---------- */
  let etendue = 4.5;                                                // demi-côté couvert par la carte de lumière : plus grand pendant que l'échiquier pivote
  function dessinerOmbres(vite) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, fOmbre); gl.viewport(0, 0, OM, OM); gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT); gl.disable(gl.CULL_FACE); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.2, 3);
    const p = P.noir; gl.useProgram(p.p); gl.uniformMatrix4fv(p.u.uSoleil, false, mSoleil);
    gl.uniform1f(p.u.uEch, 1); gl.uniformMatrix3fv(p.u.uTour, false, IDENT); gl.uniform3f(p.u.uPose, 0, 0, -.004); gl.bindVertexArray(boite); for (let i = 0; i < 5; i++) gl.drawArrays(gl.TRIANGLE_STRIP, i * 4, 4);
    gl.uniform1f(p.u.uEch, 2); for (const o of objets.values()) { if (o.a < .5) continue; const [M, q] = pose(o), f = FORMES[o.t]; gl.uniformMatrix3fv(p.u.uTour, false, M); gl.uniform3fv(p.u.uPose, q); gl.bindVertexArray(f.v); gl.drawElements(gl.TRIANGLES, f.n, gl.UNSIGNED_SHORT, 0); }
    gl.disable(gl.POLYGON_OFFSET_FILL);
    // ce que le plateau reçoit : soleil (rouge) et ciel (vert), calculés une fois pour toutes les images qui suivent
    gl.bindFramebuffer(gl.FRAMEBUFFER, fLueur); gl.viewport(0, 0, LU, LU); gl.disable(gl.DEPTH_TEST); const l = P.lueur; gl.useProgram(l.p); gl.uniformMatrix4fv(l.u.uSoleil, false, mSoleil); gl.uniform4f(l.u.uCadre, 0, 0, 1, 1); etendue = Math.abs(Math.sin(tour.v)) > .003 ? 6.4 : 4.5; gl.uniform1f(l.u.uEt, etendue); gl.uniform1i(l.u.uFin, vite ? 1 : 2); gl.bindVertexArray(qUn); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    const c = P.contact; gl.useProgram(c.p); gl.enable(gl.BLEND); gl.blendFunc(gl.DST_COLOR, gl.ZERO);
    for (const o of objets.values()) { const f = o.a * Math.max(0, 1 - o.z / .9); if (f <= 0) continue; gl.uniform4f(c.u.uCadre, o.x / etendue, o.y / etendue, 1.6 / etendue, 1.6 / etendue); gl.uniform1f(c.u.uRang, o.t - 1); gl.uniform1f(c.u.uForce, f * (o.chute ? .5 : 1)); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
    gl.disable(gl.BLEND); gl.activeTexture(gl.TEXTURE0 + T.uLueur); gl.bindTexture(gl.TEXTURE_2D, tLueur); gl.generateMipmap(gl.TEXTURE_2D);
  }
  function marges(u, w, h, C) { const e = w / W, z = doux((C.zoom - 1.02) / .3); gl.uniform2f(u.uToile, w, h); gl.uniform4f(u.uMarges, ...(C.sansMarge ? [0, 0, 0, 0] : bords.map((b, i) => i < 2 ? b * e : b * e * (.68 + .32 * z)))); gl.uniform1f(u.uPuissance, 1 + z); }
  function pieces(M, C, miroir, germe, w, h) {
    const p = P.piece, u = p.u; gl.useProgram(p.p); marges(u, w, h, miroir < 0 ? { sansMarge: true, zoom: 1 } : C); gl.uniformMatrix4fv(u.uVue, false, M); gl.uniformMatrix4fv(u.uSoleil, false, mSoleil); gl.uniform3f(u.uOeil, C.e[0], C.e[1], C.e[2] * miroir); gl.uniform1f(u.uInv, C.inv); gl.uniform1f(u.uReflet, miroir < 0 ? 1 : 0); gl.uniform1i(u.uFin, finesse); gl.uniform1f(u.uEt, etendue); gl.uniform1f(u.uGerme, germe);
    gl.uniform2f(u.uSpin, Math.cos(tour.v), Math.sin(tour.v)); gl.uniform3fv(u.uSolMoyen, coul.solMoyen); gl.uniform1f(u.uTeint, coul.teint); gl.uniform3fv(u.uCases, coul.cases);
    gl.enable(gl.CULL_FACE); gl.frontFace(miroir < 0 ? gl.CW : gl.CCW);
    const L = [...objets.values()].sort((a, b) => a.s - b.s || a.t - b.t); let s = 0, t = 0;
    for (const o of L) {
      if (o.a <= .01) continue;
      if (o.s !== s) { s = o.s; gl.uniform3fv(u.uTeinte, s > 0 ? coul.blancs : coul.noirs); gl.uniform1f(u.uVernis, s > 0 ? .62 : .98); gl.uniform1f(u.uRug, s > 0 ? .19 : .17); gl.uniform1f(u.uContraste, s > 0 ? .34 : .62); }
      if (o.t !== t) { t = o.t; gl.bindVertexArray(FORMES[t].v); }
      const [m, q] = pose(o); gl.uniformMatrix3fv(u.uTour, false, m); gl.uniform3fv(u.uPose, q); gl.uniform1f(u.uVoile, o.a); gl.uniform1f(u.uLeve, o.z); gl.uniform3f(u.uGrain, o.g, o.g * 1.7, o.g * 3.1); gl.drawElements(gl.TRIANGLES, FORMES[t].n, gl.UNSIGNED_SHORT, 0);
    }
    gl.disable(gl.CULL_FACE); gl.frontFace(gl.CCW);
  }
  function scene(cible, w, h, C, germe) {
    // miroir : les pièces vues à travers le plateau, à demi-taille
    gl.bindFramebuffer(gl.FRAMEBUFFER, fMiroir); gl.viewport(0, 0, taille[0] >> 1, taille[1] >> 1); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); pieces(matrice(C, -1), C, -1, germe, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, cible); gl.viewport(0, 0, w, h); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); const M = matrice(C, 1), n = Math.cos(tour.v), s = Math.sin(tour.v);
    // table : seulement l'ombre, par-dessus le fond de la page
    let p = P.table; gl.useProgram(p.p); marges(p.u, w, h, C); gl.uniformMatrix4fv(p.u.uVue, false, M); gl.uniformMatrix4fv(p.u.uSoleil, false, mSoleil); gl.uniform2f(p.u.uSpin, n, s); gl.uniform3fv(p.u.uOm, coul.om); gl.uniform1i(p.u.uFin, finesse); gl.uniform1f(p.u.uGerme, germe); gl.bindVertexArray(qTable); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(boite); p = P.chant; gl.useProgram(p.p); marges(p.u, w, h, C); gl.uniformMatrix4fv(p.u.uVue, false, M); gl.uniform2f(p.u.uSpin, n, s); gl.uniform3fv(p.u.uCadre, coul.cadreV || [.36, .21, .16]); gl.uniform3fv(p.u.uOeil, C.e); gl.uniform1f(p.u.uInv, C.inv);
    for (let i = 0; i < 4; i++) { const N = normales[i], milieu = [(coins[i][0] + coins[(i + 1) % 4][0]) / 2, (coins[i][1] + coins[(i + 1) % 4][1]) / 2]; if (N[0] * (C.e[0] - milieu[0] * C.inv) + N[1] * (C.e[1] - milieu[1] * C.inv) <= 0) continue; gl.uniform3fv(p.u.uN, N); gl.drawArrays(gl.TRIANGLE_STRIP, 4 + i * 4, 4); }
    p = P.plateau; gl.useProgram(p.p); const u = p.u; marges(u, w, h, C); gl.uniformMatrix4fv(u.uVue, false, M); gl.uniform3fv(u.uOeil, C.e); gl.uniform1f(u.uInv, C.inv); gl.uniform2f(u.uSpin, n, s); gl.uniform1f(u.uGerme, germe); gl.uniform2f(u.uEcran, w, h); gl.uniform1f(u.uEt, etendue);
    const Q = Math.round(cam.az / (Math.PI / 2)), dq = Math.abs(cam.az - Q * Math.PI / 2), demi = Math.round(tour.v / Math.PI), droit = Math.abs(tour.v - demi * Math.PI);
    gl.uniform2f(u.uQuart, Math.round(Math.cos(Q * Math.PI / 2)), Math.round(Math.sin(Q * Math.PI / 2))); gl.uniform1f(u.uPair, Q & 1 ? 0 : 1); gl.uniform1f(u.uVoirCoord, voirCoord * doux((45 * RAD - dq) / (5 * RAD)) * doux(1 - droit / .12));
    gl.uniform1f(u.uTeint, coul.teint); gl.uniform3fv(u.uCases, coul.cases); gl.uniform3fv(u.uEclat, coul.eclat); gl.uniform3fv(u.uOr, coul.or); gl.uniform3fv(u.uCoord, coul.coord); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    pieces(M, C, 1, germe, w, h);
  }
  function ateliers(w, h) {                                         // (re)crée les images de travail
    if (taille[0] === w && taille[1] === h) return; taille = [w, h];
    for (const t of [tMiroir, tBrut, tSomme]) if (t) gl.deleteTexture(t); for (const f of [fMiroir, fBrut, fSomme]) if (f) gl.deleteFramebuffer(f); for (const r of [pMiroir, pBrut]) if (r) gl.deleteRenderbuffer(r);
    const prof = (a, b) => { const r = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, r); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, a, b); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, r); return r; };
    tMiroir = tex(T.uMiroirs); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w >> 1, h >> 1); fMiroir = cadre([gl.COLOR_ATTACHMENT0, tMiroir]); pMiroir = prof(w >> 1, h >> 1);
    if (PASSES) { tBrut = tex(T.uImage); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h); fBrut = cadre([gl.COLOR_ATTACHMENT0, tBrut]); pBrut = prof(w, h); tSomme = tex(T.uImage); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, w, h); fSomme = cadre([gl.COLOR_ATTACHMENT0, tSomme]); }
  }
  function copier(t, cible, w, h, part) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, cible); gl.viewport(0, 0, w, h); gl.disable(gl.DEPTH_TEST); gl.activeTexture(gl.TEXTURE0 + T.uImage); gl.bindTexture(gl.TEXTURE_2D, t); const c = P.copie; gl.useProgram(c.p); gl.uniform4f(c.u.uCadre, 0, 0, 1, 1); gl.uniform4f(c.u.uFondu, 0, 0, 0, 1); gl.bindVertexArray(qUn);
    if (part < 1) { gl.enable(gl.BLEND); gl.blendColor(0, 0, 0, part); gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA); } gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.disable(gl.BLEND);
  }
  const plein = () => { const e = Math.min(dpr, 3), px = W * H * e * e; return e * Math.min(1, Math.sqrt(2.8e6 / px)); };
  function ajusterToile(e) { const w = Math.max(2, Math.round(W * e)), h = Math.max(2, Math.round(H * e)); if (toile.width !== w || toile.height !== h) { toile.width = w; toile.height = h; } ateliers(w, h); return [w, h]; }

  // Boucle d'affichage : elle ne tourne que lorsqu'il y a quelque chose à montrer
  function demander() { if (actif && !boucle) boucle = requestAnimationFrame(image); }
  function image(t) {
    boucle = 0; if (!actif || !W || gl.isContextLost()) return;
    const dt = dernier ? Math.min(60, t - dernier) : 16; let bouge = animer(t);
    if (voyage) { const k = borne((t - voyage.t) / voyage.d, 0, 1), f = voyage.vif ? 1 - (1 - k) ** 3 : doux(k); for (const n in voyage.a) cam[n] = voyage.a[n] + (voyage.b[n] - voyage.a[n]) * f; if (k >= 1) { const fini = voyage.fini; voyage = null; if (fini) { vieux = true; setTimeout(fini); } } bouge = true; surMouvement(); }
    else if (elan) { const f = Math.exp(-dt / 170); cam.az += elan.az * dt; cam.el = borne(cam.el + elan.el * dt, 13 * RAD, 90 * RAD); elan.az *= f; elan.el *= f; if (Math.abs(elan.az) + Math.abs(elan.el) < 2e-5) elan = null; bouge = true; surMouvement(); }
    if (vieux || bouge) {
      if (dernier && bouge && t - dernier < 200) { lent = lent * .85 + (t - dernier) * .15; if (lent > 30 && qualite > .5) { qualite = Math.max(.5, qualite * .82); lent = 18; } } else lent = 16;
      finesse = bouge && qualite < 1 ? 1 : 2; if (ombresVieilles || (hatives && !bouge)) { if (ombresVieilles) tournerBoite(); hatives = bouge; dessinerOmbres(hatives); ombresVieilles = false; }
      const [w, h] = ajusterToile(plein() * (bouge ? qualite : 1)); scene(null, w, h, cadrer(), 0); vieux = bouge; passes = 0; repos = t; dernier = t; return demander();
    }
    // immobile : chaque image s'ajoute aux précédentes, les contours et les ombres deviennent parfaitement lisses
    if (t - repos > 90 && passes < PASSES) {
      finesse = 2; const [w, h] = ajusterToile(plein()), i = passes++, C = cadrer(), h2 = (b, n) => { let f = 1, r = 0; for (n++; n > 0; n = Math.floor(n / b)) { f /= b; r += f * (n % b); } return r; };
      C.cx += (h2(2, i) - .5) * W / w; C.cy += (h2(3, i) - .5) * H / h; scene(fBrut, w, h, C, i + 1); copier(tBrut, fSomme, w, h, i ? 1 / (i + 1) : 1); if (i > 2) copier(tSomme, null, w, h, 1);
    }
    dernier = 0; if (passes < PASSES) demander();
  }
  let repos = 0, finesse = 2, hatives = false;                      // hatives : ombres dessinées à la hâte pendant un mouvement

  /* ---------- Mouvements des pièces ---------- */
  function animer(t) {
    let oui = false;
    if (tour.d) { const k = borne((t - tour.t) / tour.d, 0, 1); tour.v = tour.a + (tour.b - tour.a) * doux(k); if (k >= 1) { tour.d = 0; tour.v = ((Math.round(tour.b / Math.PI) % 2 + 2) % 2) * Math.PI; if (tour.fini) { const f = tour.fini; tour.fini = null; setTimeout(f); } } oui = true; for (const [pc, o] of objets) if (o.b) placer(o, o.b); }
    for (const [pc, o] of objets) {
      const A = o.anim; if (A) { const k = borne((t - A.t) / A.d, 0, 1), f = A.vif ? 1 - (1 - k) ** 3 : doux(k); o.x = A.x0 + (A.x1 - A.x0) * f; o.y = A.y0 + (A.y1 - A.y0) * f + (A.cote ? -A.cote * Math.sin(Math.PI * f) : 0); o.z = A.z0 * (1 - f) + (A.z1 || 0) * f + A.h * 4 * f * (1 - f); if (k >= 1) o.anim = null; oui = true; }
      if (o.leve !== undefined && !A) { const d = o.leve - o.z; if (Math.abs(d) > .002) { o.z += d * .28; oui = true; } else if (o.z !== o.leve) { o.z = o.leve; oui = true; } }
      if (o.fondu) { const k = (t - o.fondu.t) / o.fondu.d; if (k >= 0) { o.a = borne(o.fondu.sens > 0 ? k : 1 - k, 0, 1); if (k >= 1) { o.fondu = null; if (o.sort) objets.delete(pc); } } oui = true; }
      if (o.mue && t >= o.mue.t) { o.t = o.mue.p; o.tz = o.t === 2 ? 24 * RAD : 0; o.mue = null; oui = true; }
      if (o.tombe) { const k = borne((t - o.tombe) / 430, 0, 1); o.chute = Math.max(1e-4, k * k * (1.9 - .9 * k)); if (k >= 1) { o.tombe = 0; o.chute = 1; } oui = true; }
    }
    if (oui) ombresVieilles = true; return oui;
  }
  const versSalle = ([x, y]) => { const c = Math.cos(tour.v), s = Math.sin(tour.v); return [x * c - y * s, x * s + y * c]; };   // du plateau à la pièce où l'on joue
  function placer(o, b) { [o.x, o.y] = versSalle(b); }
  const versPlateau = (x, y) => { const c = Math.cos(tour.v), s = Math.sin(tour.v); return [x * c + y * s, y * c - x * s]; };
  const bouger = () => { ombresVieilles = vieux = true; demander(); };

  const V = {
    cam, REPOS, get actif() { return actif; }, get immobile() { return passes >= PASSES && !boucle; },
    surMouvement(f) { surMouvement = f; },
    tailler(w, h, r, d, m) { bords = [m[0], m[1], m[3], m[2]]; if (w === W && h === H && r.x === R.x && r.y === R.y && r.w === R.w && r.h === R.h && d === dpr) return; W = w; H = h; R = r; dpr = d; vieux = true; demander(); },
    allumer(oui) { if (actif === oui) return; actif = oui; dernier = 0; if (oui) { ombresVieilles = vieux = true; demander(); } else { cancelAnimationFrame(boucle); boucle = 0; voyage = elan = null; } },
    etat: () => [...objets.values()].filter(o => !o.sort).map(o => ({ t: o.t * o.s, b: versPlateau(o.x, o.y), z: o.z, a: o.a, chute: o.chute, tz: o.tz })),     // pour les vérifications
    peindreMaintenant() { cancelAnimationFrame(boucle); boucle = 0; vieux = true; image(performance.now()); },
    // couleurs : { image, teint, cadre, clair, fonce, blancs, noirs, eclat, or, coord, om } en texte #rrvvbb
    couleurs(c) {
      const v = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255), l = h => v(h).map(x => x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4);
      coul = { teint: c.teint ? 1 : 0, cadreV: v(c.cadre), blancs: l(c.blancs), noirs: l(c.noirs), eclat: v(c.eclat), or: v(c.or), coord: v(c.coord), om: v(c.om), solMoyen: l(c.clair).map((x, i) => (x + l(c.fonce)[i]) / 2), cases: new Float32Array([c.cadre, c.clair, c.fonce].flatMap(h => { const x = v(h), e = Math.min(1 / .9, 1 / Math.max(.004, ...x)); return x.map(y => y * e); })) };
      if (c.image) { gl.activeTexture(gl.TEXTURE0 + T.uPlateau); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c.image); gl.generateMipmap(gl.TEXTURE_2D); }
      vieux = true; demander();
    },
    lettres(police) {                                               // a à h, puis 1 à 8
      const k = document.createElement('canvas'); k.width = 2048; k.height = 128; const g = k.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 2048, 128); g.fillStyle = '#fff'; g.font = `500 70px ${police}`; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
      [...'abcdefgh12345678'].forEach((c, i) => { const m = g.measureText(c), h = g.measureText(i < 8 ? 'x' : '1').actualBoundingBoxAscent; g.fillText(c, i * 128 + 64, 64 + h / 2); }); gl.activeTexture(gl.TEXTURE0 + T.uGlyphes); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, k); gl.generateMipmap(gl.TEXTURE_2D); vieux = true; demander();
    },
    marquer(L) {                                                    // liste de [case 0x88, canal, valeur]
      marques.fill(0); for (const [c, n, v] of L) { const i = ((c >> 4) * 8 + (c & 7)) * 4 + n; marques[i] = n ? marques[i] | v : v; }
      gl.activeTexture(gl.TEXTURE0 + T.uMarques); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 8, 8, gl.RGBA_INTEGER, gl.UNSIGNED_BYTE, marques); vieux = true; demander();
    },
    /* Pièces ; b : place sur le plateau, [x, y] depuis le centre */
    ajouter(pc, p, b, fondu) { const o = { t: Math.abs(p), s: Math.sign(p), x: 0, y: 0, z: 0, a: 1, b, chute: 0, tz: Math.abs(p) === 2 ? 24 * RAD : 0, g: (objets.size * .37) % 3 }; placer(o, b); if (fondu) { o.a = 0; o.fondu = { t: performance.now(), d: 200, sens: 1 }; } objets.set(pc, o); bouger(); },
    retirer(pc, delai) { const o = objets.get(pc); if (!o) return; if (delai === undefined) objets.delete(pc); else { o.sort = true; o.fondu = { t: performance.now() + Math.max(0, delai - 110), d: 120, sens: -1 }; } bouger(); },
    vider() { objets.clear(); bouger(); },
    contient: pc => objets.has(pc),
    aller(pc, b, ms, haut, cote) { const o = objets.get(pc); if (!o) return; o.b = b; o.leve = undefined; const [x, y] = versSalle(b); if (!ms || tour.d) { o.x = x; o.y = y; o.z = 0; o.anim = null; } else o.anim = { t: performance.now(), d: ms, x0: o.x, y0: o.y, z0: o.z, x1: x, y1: y, h: haut || 0, cote: cote || 0 }; bouger(); },
    lever(pc, h) { const o = objets.get(pc); if (!o) return; o.leve = h; bouger(); },
    tirer(pc, x, y) { const o = objets.get(pc); if (!o) return; o.anim = null; o.x = borne(x, -5.2, 5.2); o.y = borne(y, -5.2, 5.2); bouger(); return [o.x, o.y]; },
    ou: pc => { const o = objets.get(pc); return o && [o.x, o.y, o.z]; },
    changer(pc, p, delai) { const o = objets.get(pc); if (!o) return; o.mue = { p: Math.abs(p), t: performance.now() + (delai || 0) }; bouger(); },
    coucher(pc, oui, anime) { const o = objets.get(pc); if (!o || (!!o.chute || !!o.tombe) === !!oui) return; if (oui) o.vers = chuteLibre(o); if (oui && anime) o.tombe = performance.now(); else { o.tombe = 0; o.chute = oui ? 1 : 0; } bouger(); },
    tourner(v, ms, fini) { const b = v ? Math.PI : 0; if (!ms) { tour.v = b; tour.d = 0; for (const o of objets.values()) { o.anim = null; placer(o, o.b); } tournerBoite(); return bouger(); } for (const o of objets.values()) if (o.anim) { o.anim = null; o.z = 0; } tour.a = tour.v; tour.b = Math.ceil((tour.v + .01) / Math.PI) * Math.PI; if ((Math.round(tour.b / Math.PI) & 1) !== (v ? 1 : 0)) tour.b += Math.PI; tour.t = performance.now(); tour.d = ms; tour.fini = fini; bouger(); },
    /* Caméra */
    orbiter(daz, del) { elan = voyage = null; cam.az += daz; cam.el = borne(cam.el + del, 13 * RAD, 90 * RAD); vieux = true; demander(); surMouvement(); },
    lancer(vaz, vel) { elan = Math.abs(vaz) + Math.abs(vel) > 2e-4 ? { az: vaz, el: vel } : null; demander(); },
    zoomer(f, px, py, dx = 0, dy = 0) {                             // le point sous les doigts reste sous les doigts
      elan = voyage = null; const v = rayon(px, py), z = borne(cam.zoom * f, 1, 6); let g = v.a(0); if (v.d[2] > -.08 || Math.hypot(g[0], g[1]) > 9) g = [cam.x, cam.y]; cam.zoom = z; const C = cadrer(), sx = px + dx + R.x - C.cx, sy = C.cy - py - dy - R.y, [gx, gy] = C.proj(g[0], g[1], 0), qx = gx - sx / C.k, qy = gy - sy / C.k;
      const o = [0, 1, 2].map(i => qx * C.r[i] + qy * C.u[i]), d = [0, 1, 2].map(i => o[i] * C.inv - C.e[i]), t = -o[2] / d[2]; cam.x = borne(o[0] + t * d[0], -4.4, 4.4); cam.y = borne(o[1] + t * d[1], -4.4, 4.4); if (z === 1) cam.x = cam.y = 0; vieux = true; demander(); surMouvement();
    },
    partir(b, ms, fini, vif) { elan = null; const a = {}; for (const n in b) { a[n] = cam[n]; if (n === 'az') { a.az = ((cam.az + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI; cam.az = a.az; } } if (!ms) { Object.assign(cam, b); vieux = true; demander(); surMouvement(); if (fini) fini(); return; } voyage = { a, b, t: performance.now(), d: ms, fini, vif }; demander(); },
    arreter() { elan = voyage = null; },
    projeter, toucher, salle: versSalle, plateau: versPlateau, echelle: () => cadrer().k, rayon: (px, py, z) => rayon(px, py).a(z),
    perdre() { const x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); }
  };
  tournerBoite(); return V;
}
return { creer };
})();
