let coverSerial33=0
function cover33(t){
 const mode=prefs.cover
 if(mode==='custom'&&/^data:image\/(?:png|jpeg|webp);base64,[\w+/=]+$/.test(t.v3Cover||''))return '<img alt="" style="display:block;width:100%;height:100%;object-fit:cover" src="'+t.v3Cover+'">'
 const id=String(t.id||t.title||''),key='cv33'+(++coverSerial33)
 let seed=[...id].reduce((h,c)=>Math.imul(h^c.codePointAt(0),16777619)>>>0,2166136261)
 const i=/^v3story[0-5]$/.test(id)?Number(id.slice(-1)):seed%6
 const random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296)
 const [sky,glow,far,mid,base,sun]=[
 ['#f2dcd3','#e7a191','#c77d73','#854c56','#442b38','#fff2d5'],
 ['#182b42','#65829d','#385473','#243953','#122339','#ffe8bb'],
 ['#efe5c9','#a7b9a8','#80968a','#41665c','#203f38','#dc895b'],
 ['#eee1ef','#bea2ce','#967dab','#6a547c','#3d324e','#fff1d1'],
 ['#f5dab7','#dd9c6d','#be7256','#805451','#473541','#ffedc4'],
 ['#b8ced3','#dbdfce','#789599','#4d727c','#253d4a','#ffe8bd']][i]
 let scene=''
 function dot(x,y,r,c){return '<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+c+'"/>'}
 function stroke(d,c,w){return '<path d="'+d+'" fill="none" stroke="'+c+'" stroke-linecap="round" stroke-width="'+w+'"/>'}
 const start='<svg aria-hidden="true" width="100%" height="100%" style="display:block" viewBox="0 0 120 160" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="'+key+'" x2="0" y2="1"><stop stop-color="'+sky+'"/><stop offset=".66" stop-color="'+glow+'"/><stop offset="1" stop-color="'+mid+'"/></linearGradient><linearGradient id="'+key+'b"><stop stop-opacity=".28"/><stop offset=".035" stop-color="#fff" stop-opacity=".25"/><stop offset=".068" stop-opacity=".16"/><stop offset=".09" stop-opacity="0"/></linearGradient></defs>'
 const end='<rect width="120" height="160" fill="url(#'+key+'b)"/></svg>'
 if(['solid','avatar','letter'].includes(mode)){
  const label=mode==='avatar'?[...String(t.character||'藏')][0]:mode==='solid'?'✦':[...String(t.title||'番外录')].slice(0,7).join('')
  const vertical=mode==='letter'
  return start+'<rect width="120" height="160" fill="'+base+'"/><rect x="16" y="11" width="94" height="138" fill="none" stroke="'+glow+'" opacity=".55"/><text x="63" y="80" text-anchor="middle" dominant-baseline="central" font-family="SimSun,serif" font-size="'+(vertical?16:mode==='solid'?20:49)+'" writing-mode="'+(vertical?'vertical-rl':'horizontal-tb')+'" fill="'+sun+'">'+escapeHtml(label)+'</text>'+end
 }
 scene='<rect width="120" height="160" fill="url(#'+key+')"/>'
 if(i===1)for(let a=0;a<82;a++)scene+=dot(~~(random()*120),~~(random()*84),(random()*.86+.2).toFixed(1),sun)
 if(i!==5)scene+=dot([78,45,67,74,49][i],[43,45,48,33,82][i],[18,21,15,18,24][i],sun)
 for(let n=0;n<3;n++){
  const color=[far,mid,base][n],horizon=81+n*28
  let d='M0 160'
  for(let x=0;x<=120;x+=2){
   let y=Math.round(horizon+Math.sin(x/17+i*1.7+n*2)*12+Math.cos(x/6+n)*4+random()*5)
   if(i===4&&n===0)y+=13
   d+='L'+x+' '+y
   if(n>0&&i!==5&&random()>.4){
    const h=~~(5+random()*n*12)
    d+='l-3 -2 2 -2 -1 -2 2 -'+h+' 2 '+h+' -1 2 2 2 -3 2'
   }
  }
  scene+='<path d="'+d+'L120 160Z" fill="'+color+'"/>'
 }
 if(i===0||i===3){
  scene+=stroke('M-5 110Q31 58 19 6M10 87Q20 72 51 65M20 55L43 27M20 61L4 37',base,2.3)
  for(const [a,b] of [[18,16],[35,33],[12,45],[23,52],[44,65],[17,79],[6,30]]){
   for(let j=0;j<6;j++){
    const x=Math.round(a+random()*17-8),y=Math.round(b+random()*15-8)
    const c=[sun,mid,i===0?'#f6c2b0':'#c6adde'][j%3]
    for(let p=0;p<5;p++)scene+=dot(Math.round(x+Math.cos(p*1.257)*3),Math.round(y+Math.sin(p*1.257)*3),2.3,c)
    scene+=dot(x,y,1.2,glow)
   }
  }
 }
 if(i===4){
  scene+='<path d="M0 114H120V160H0Z" fill="'+glow+'"/>'
  for(let a=0;a<29;a++)scene+=stroke('M'+~~(random()*119)+' '+~~(116+random()*44)+'h'+~~(4+random()*18),a%2?far:sun,.7)
  scene+='<path fill="'+base+'" d="M40 134L75 134L69 138H47ZM58 132V101L71 132ZM56 132V111L47 132Z"/>'
 }
 if(i===5){
  scene+=stroke('M70 148V65Q70 48 88 52',base,3)
  scene+='<path d="M80 57L88 48L96 57V74H80Z" fill="'+base+'"/><path d="M82 58H94V71H82Z" fill="'+sun+'"/>'
  for(let a=0;a<52;a++)scene+=stroke('M'+~~(random()*120)+' '+~~(random()*160)+'l-3 8','#ffffff66',.8)
 }
 if(i!==1&&i!==5)for(let a=0;a<3;a++)scene+=stroke('M'+(49+a*10)+' '+(62-Math.abs(1-a)*4)+'q3 -1 5 3q1 -4 5 -4',base,1)
 return start+scene+end
}
