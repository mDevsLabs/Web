import * as T from 'three';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
// FXAA consumes sRGB after OutputPass. Grade and apply contrast-adaptive micro-sharpening
// in the same fullscreen pass rather than allocating extra render targets.
const output='gl_FragColor = ApplyFXAA( tDiffuse, resolution.xy, vUv );';
if(!FXAAShader.fragmentShader.includes(output))throw new Error('Unsupported FXAA shader revision');
export const ultraOutputShader={
  // grade : étalonnage par quartier (Blackowl) ; sunScreen/sunHalo : halo solaire léger ; tDepth/blur* : flou progressif au loin (netteté maximale de proche).
  uniforms:{...FXAAShader.uniforms,time:{value:0},strength:{value:0},clarity:{value:.16},texel:{value:new T.Vector2(1/1280,1/720)},grade:{value:new T.Color(1,1,1)},sunScreen:{value:new T.Vector2(.5,.5)},sunHalo:{value:0},tDepth:{value:null as T.Texture|null},hasDepth:{value:0},cameraNear:{value:.055},cameraFar:{value:620},blurStart:{value:92},blurEnd:{value:245},blurStrength:{value:0}},
  vertexShader:FXAAShader.vertexShader,
  fragmentShader:'uniform float clarity;\nuniform vec3 grade;\nuniform vec2 sunScreen;\nuniform float sunHalo;\nuniform sampler2D tDepth;\nuniform float hasDepth;\nuniform float cameraNear;\nuniform float cameraFar;\nuniform float blurStart;\nuniform float blurEnd;\nuniform float blurStrength;\nfloat bwLinearDepth(float d){float zNdc=d*2.-1.;return (2.*cameraNear*cameraFar)/max(.0001,cameraFar+cameraNear-zNdc*(cameraFar-cameraNear));}\n'+FXAAShader.fragmentShader.replace(output,`
    vec4 aa=ApplyFXAA(tDiffuse,resolution.xy,vUv);
    vec3 c=aa.rgb;
    float farBlurMix=0.;
    float sharpFade=0.;
    if(hasDepth>.5){
      float rawD=texture2D(tDepth,vUv).r;
      if(rawD<1.){
        float viewDist=bwLinearDepth(rawD);
        sharpFade=smoothstep(blurStart*.55,blurEnd,viewDist);
        farBlurMix=smoothstep(blurStart,blurEnd,viewDist)*clamp(blurStrength,0.,1.);
        if(farBlurMix>.01){
          float rad=mix(1.1,3.1,farBlurMix);
          vec2 stepUv=resolution.xy*rad;
          vec2 diagUv=stepUv*.7071;
          vec3 acc=c;
          float wSum=1.;
          vec2 offs[8];
          offs[0]=vec2(stepUv.x,0.);offs[1]=vec2(-stepUv.x,0.);
          offs[2]=vec2(0.,stepUv.y);offs[3]=vec2(0.,-stepUv.y);
          offs[4]=vec2(diagUv.x,diagUv.y);offs[5]=vec2(-diagUv.x,diagUv.y);
          offs[6]=vec2(diagUv.x,-diagUv.y);offs[7]=vec2(-diagUv.x,-diagUv.y);
          for(int i=0;i<8;i++){
            vec2 sUv=clamp(vUv+offs[i],vec2(.001),vec2(.999));
            float sRaw=texture2D(tDepth,sUv).r;
            float sW=sRaw>=1.?1.:smoothstep(blurStart*.72,blurStart,bwLinearDepth(sRaw));
            acc+=texture2D(tDiffuse,sUv).rgb*sW;
            wSum+=sW;
          }
          c=mix(c,acc/wSum,farBlurMix*.84);
        }
      }
    }
    vec3 nN=texture2D(tDiffuse,vUv+vec2(0.,resolution.y)).rgb;
    vec3 nS=texture2D(tDiffuse,vUv-vec2(0.,resolution.y)).rgb;
    vec3 nE=texture2D(tDiffuse,vUv+vec2(resolution.x,0.)).rgb;
    vec3 nW=texture2D(tDiffuse,vUv-vec2(resolution.x,0.)).rgb;
    vec3 avg=(nN+nS+nE+nW)*.25;
    float nearSharp=clamp(clarity*2.4,0.,.44)*(1.-sharpFade);
    vec3 sharp=c+(c-avg)*nearSharp;
    float luminance=dot(sharp,vec3(.2126,.7152,.0722));
    vec3 contrast=clamp((sharp-.5)*1.06+.5,0.,1.);
    vec3 split=vec3(-.006,.004,.011)*(1.-luminance)+vec3(.012,.005,-.005)*luminance;
    float vig=1.-dot(vUv-.5,vUv-.5)*.14;
    c=mix(c,clamp((contrast+split)*vig,0.,1.),clamp(clarity*3.,0.,1.));
    float fxOn=clamp(clarity*12.,0.,1.);
    c=clamp(c*mix(vec3(1.),grade,fxOn),0.,1.);
    if(sunHalo>.001&&fxOn>0.){
      vec3 atSun=texture2D(tDiffuse,clamp(sunScreen,vec2(.002),vec2(.998))).rgb;
      float open=smoothstep(.55,.88,dot(atSun,vec3(.2126,.7152,.0722)));
      vec2 d=vUv-sunScreen;d.x*=resolution.y/resolution.x;float r2=dot(d,d);
      c=clamp(c+vec3(1.,.8,.55)*(exp(-r2*16.)*.16+exp(-r2*160.)*.14)*sunHalo*open*fxOn,0.,1.);
    }
    gl_FragColor=vec4(c,aa.a);`),
};
