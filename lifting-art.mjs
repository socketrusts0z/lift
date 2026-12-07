export const animatedLiftingArt=new Set(['barbell','dumbbell','progress']);

const easeOut=value=>1-(1-Math.min(1,Math.max(0,value)))**3;

export function drawLiftingArt(canvas,palette,frame=1){
  const kind=canvas.dataset.liftingArt;
  const drifting=Object.hasOwn(canvas.dataset,'driftingGear');
  if(!Object.hasOwn(drawings,kind))return;
  const pen=canvas.getContext('2d');
  if(!pen)return;

  const {accent,soft,surface}=palette;
  const width=drifting?180:240;
  const left=(240-width)/2;
  const scale=canvas.width/width;
  pen.setTransform(scale,0,0,canvas.height/156,-left*scale,0);
  pen.clearRect(left,0,width,156);

  function ellipse(x,y,rx,ry,color,opacity=1){
    pen.globalAlpha=opacity;
    pen.fillStyle=color;
    pen.beginPath();
    pen.ellipse(x,y,rx,ry,0,0,Math.PI*2);
    pen.fill();
  }
  function box(x,y,width,height,radius,color,opacity=1){
    pen.globalAlpha=opacity;
    pen.fillStyle=color;
    pen.beginPath();
    if(pen.roundRect)pen.roundRect(x,y,width,height,radius);
    else pen.rect(x,y,width,height);
    pen.fill();
  }

  function line(points,color,width,opacity=1){
    pen.globalAlpha=opacity;
    pen.strokeStyle=color;
    pen.lineWidth=width;
    pen.lineCap='round';
    pen.lineJoin='round';
    pen.beginPath();
    pen.moveTo(...points[0]);
    for(const point of points.slice(1))pen.lineTo(...point);
    pen.stroke();
  }

  if(!drifting){
    ellipse(120,78,82,62,surface,.68);
    ellipse(120,78,68,50,soft,.72);
    ellipse(65,26,3,3,accent,.44);
    ellipse(190,125,3,3,accent,.42);
  }

  drawings[kind]({pen,ellipse,box,line,accent,soft,surface,frame});
  pen.globalAlpha=1;
}

function barbell({pen,ellipse,box,accent,surface,frame}){
  pen.save();
  pen.translate(120,78);
  pen.rotate(-Math.PI/8);

  // The shaft stays visible between the plates and at the ends.
  box(-102,-5,204,10,5,accent,.86);
  box(-39,-10,78,20,8,accent);
  box(-34,-6,68,3,1.5,surface,.38);
  for(const x of [-31,-23,-15,-7,1,9,17,25]){
    box(x,-2,3,8,1.5,surface,.3);
  }

  for(const side of [-1,1]){
    const outer=side*(78+14*(1-easeOut((frame-.12)/.88)));
    const inner=side*(59+11*(1-easeOut(frame/.88)));
    box(outer-7,-23,14,46,5,accent,.78);
    ellipse(outer,0,8,23,accent);
    box(inner-9,-31,18,62,6,accent,.9);
    ellipse(inner+side*6,0,12,31,accent);
    ellipse(inner+side*8,0,7.5,23,surface,.72);
    ellipse(inner+side*8,0,5,17,accent);
    ellipse(inner+side*8,0,2.8,7,surface,.8);
  }

  pen.restore();
}

function plate({ellipse,accent,surface,soft}){
  ellipse(125,83,51,50,accent,.56);
  ellipse(116,75,51,50,accent);
  ellipse(116,75,40,39,soft);
  ellipse(116,75,32,31,accent);
  ellipse(116,75,11,10,surface);
  ellipse(116,75,5,5,soft);
  for(const [x,y] of [[116,54],[137,75],[116,96],[95,75]]){
    ellipse(x,y,5,4,surface,.7);
  }
}

function dumbbell({pen,box,accent,soft,surface,frame}){
  const offset=1-easeOut(frame);
  pen.save();
  pen.translate(120,78+offset*9);
  pen.rotate(-Math.PI/6+offset*.2);
  box(-67,-11,134,22,10,accent);
  box(-26,-6,52,4,2,surface,.6);
  for(const side of [-1,1]){
    box(side*53-18,-27,36,54,10,accent);
    box(side*47-13,-22,26,44,8,soft);
    box(side*47-7,-15,14,30,5,accent);
  }
  pen.restore();
}

function logbook({pen,box,line,ellipse,accent,soft,surface}){
  pen.save();
  pen.translate(104,75);
  pen.rotate(-Math.PI/13);
  box(-40,-43,80,94,9,accent,.32);
  box(-43,-48,80,94,9,accent);
  box(-32,-38,59,74,5,surface);
  for(const y of [-22,-4,14]){
    box(-49,y,21,4,2,soft);
    line([[-20,y+5],[-15,y+10],[-8,y+1]],accent,3);
    box(0,y+4,16,3,1.5,accent,.6);
  }
  pen.restore();
  ellipse(157,103,26,25,accent,.64);
  ellipse(153,98,26,25,accent);
  ellipse(153,98,18,17,soft);
  ellipse(153,98,8,8,surface);
}

function progress({box,line,ellipse,accent,soft,surface,frame}){
  const bars=[[62,31,.65],[105,48,.82],[148,70,1]];
  for(const [index,[x,height,opacity]] of bars.entries()){
    const grown=height*easeOut((frame-index*.12)/.76);
    if(grown<=0)continue;
    const y=124-grown;
    box(x,y,28,grown,7,accent,opacity);
    if(grown>=12)box(x+8,y+8,12,4,2,surface,.7);
  }
  const climb=[[73,77],[119,56],[162,34]];
  const opacity=easeOut((frame-.56)/.44);
  line(climb,accent,5,opacity);
  for(const [x,y] of climb){
    ellipse(x,y,6,6,accent,opacity);
    ellipse(x,y,2.5,2.5,soft,opacity);
  }
}

function kettlebell({box,ellipse,line,accent,surface,soft}){
  box(94,26,52,59,18,accent);
  box(104,36,32,32,10,surface);
  ellipse(120,92,40,37,accent);
  box(81,107,78,19,8,accent);
  ellipse(120,93,23,20,soft);
  for(const y of [87,94,101])line([[110,y],[130,y]],accent,2.5);
  for(const [x,y] of [[116,87],[126,94],[114,101]])ellipse(x,y,3.5,3.5,accent);
}

function collar({ellipse,line,accent,soft,surface}){
  ellipse(120,64,35,37,accent);
  ellipse(120,64,25,27,soft);
  ellipse(120,64,18,19,surface);
  ellipse(120,64,11,12,soft);
  line([[100,88],[87,117],[72,121]],accent,8);
  line([[140,88],[153,117],[168,121]],accent,8);
  line([[89,115],[72,121]],accent,16);
  line([[151,115],[168,121]],accent,16);
  line([[86,115],[75,119]],surface,3,.6);
  line([[154,115],[165,119]],surface,3,.6);
}

const drawings={barbell,plate,dumbbell,logbook,progress,kettlebell,collar};
