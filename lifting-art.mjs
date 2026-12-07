export function drawBarbell(canvas,palette){
  const pen=canvas.getContext('2d');
  if(!pen)return;

  const {accent,soft,surface}=palette;
  pen.setTransform(canvas.width/240,0,0,canvas.height/156,0,0);
  pen.clearRect(0,0,240,156);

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

  ellipse(120,78,82,62,surface,.68);
  ellipse(120,78,68,50,soft,.72);
  ellipse(65,26,3,3,accent,.44);
  ellipse(190,125,3,3,accent,.42);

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
    const outer=side*78;
    const inner=side*59;
    box(outer-7,-23,14,46,5,accent,.78);
    ellipse(outer,0,8,23,accent);
    box(inner-9,-31,18,62,6,accent,.9);
    ellipse(inner+side*6,0,12,31,accent);
    ellipse(inner+side*8,0,7.5,23,surface,.72);
    ellipse(inner+side*8,0,5,17,accent);
    ellipse(inner+side*8,0,2.8,7,surface,.8);
  }

  pen.restore();
  pen.globalAlpha=1;
}
