const artColors=[['#f5ded5','#c36b61','#422a39','#fff1d5'],['#20364c','#577692','#0f1b33','#fae6bc'],['#f1e7cd','#809584','#213e36','#dd8e65'],['#e4d8ec','#9279aa','#302643','#fff0d3'],['#f0d3a2','#c37b46','#5c3327','#fff2ca'],['#cae1e5','#598699','#1d3642','#fff3db']]
let uid=0
function art(n,wide=false,colored=false){
const id='sc'+ ++uid, W=wide?380:90, H=wide?166:120
let v=299+n*43
const rnd=()=>((v=Math.imul(v,1664525)+1013904223>>>0)/4294967296)
let [sky,mid,base,sun]=wide&&!colored?['color-mix(in srgb,var(--paper) 90%,var(--tint))','color-mix(in srgb,var(--tint) 65%,var(--paper))','color-mix(in srgb,var(--ink) 72%,var(--tint))','var(--tint)']:artColors[n%6]
const nightScene=wide&&!colored
if(nightScene){base='var(--ridge34,'+base+')';mid='var(--hills34,'+mid+')';sky='var(--sky34,'+sky+')'}
let s=`<svg class="art" aria-hidden="true" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="${id}" x2="0" y2="1"><stop stop-color="${sky}"/><stop offset=".64" stop-color="${mid}" stop-opacity=".42"/><stop offset="1" stop-color="${sky}"/></linearGradient></defs><path fill="${sky}" d="M0 0h${W}v${H}H0z"/><path fill="url(#${id})" d="M0 0h${W}v${H}H0z"/>`
const cx=wide?307:n%2?34:60,cy=wide?40:34
if(nightScene)s+='<g class="moon34"><path fill="var(--moon34)" d="M312 20a20 20 0 1 0 15 30 17 17 0 0 1-15-30Z"/><g fill="var(--moon34)" opacity=".64"><circle cx="283" cy="15" r="1"/><circle cx="338" cy="28" r="1.2"/><circle cx="230" cy="25" r=".9"/><circle cx="273" cy="46" r="1.1"/><path d="M265 14l1 4 4 1-4 1-1 4-1-4-4-1 4-1Z"/></g></g>'
s+=`<circle class="${nightScene?'sun34':''}" cx="${cx}" cy="${cy}" r="${wide?24:15}" fill="${sun}" opacity="${wide?.8:1}"/>`
if(!wide&&n%2) for(let i=0;i<39;i++)s+=`<circle cx="${rnd()*W}" cy="${rnd()*57}" r="${rnd()*.77}" fill="${sun}"/>`
function pine(x,y,h,col){
let d='M0 0'
for(let a=1;a<=11;a++)d+=`L${(a*.022+rnd()*.1)*h} ${a*h/12}l${-a*.013*h} -1`
return `<g fill="${col}" transform="translate(${x} ${y-h})"><path d="${d}L0 ${h}Z"/><path d="${d}L0 ${h}Z" transform="scale(-1 1)"/></g>`}
for(let j=0;j<4;j++){
let pts=[],b=0
for(let x=0;x<W+2;x++){
b=b*.85+(rnd()-.5)*2.9
let y=wide?77+j*13+10*Math.sin(x*.042+j*2)+4*Math.sin(x*.11+j)+b-(j===3?Math.max(0,x-295)*.52:Math.max(0,x-290)*.27):60+j*12+10*Math.sin(x*.06+j+v%2*.05+n)+b
pts.push([x,y.toFixed(1)])}
let col=j<2?mid:base
s+=`<g opacity="${[.35,.55,.36,.66][j]}"><path fill="${col}" d="M${pts.join(' ')}V${wide?125:120}H0Z"/>`
if(j>1)for(let x=0;x<W;x+=2)if(!wide||x>295||x<202)s+=pine(x,+pts[x][1]+2,3+rnd()*(wide?10:7),col)
s+='</g>'}
if(wide){
s+=`<path d="M0 120H380V166H0Z" fill="${sky}" opacity=".8"/>`
for(let i=0;i<98;i++)s+=`<path d="M${rnd()*W} ${120+rnd()*46}h${rnd()*38}" stroke="${mid}" opacity="${rnd()*.55}" stroke-width=".8"/>`
s+=`<path fill="${base}" d="M260 135q12 3 27-1l-5 4h-17zM269 134q4-8 10 0z"/><path fill="none" stroke="${base}" d="M283 131l-6 10M281 134v-5m-2 2h5"/><path d="M302 166l19-12 34-9 25-18v39z" fill="${base}"/>`
for(let x=318;x<390;x+=4)s+=pine(x,160-(x-318)*.42,(x-316)*(.36+rnd()*.68),base)
}else{
for(let x=0;x<100;x+=4)s+=pine(x,124,Math.pow(Math.abs(42-x)/45,2)*35+7+rnd()*29,base)
if(n===0||n===3)for(let i=0;i<13;i++){let x=rnd()*33,y=8+rnd()*68;s+=`<path d="M-3 95Q1 51 ${x} ${y}" stroke="${base}" stroke-width=".8" fill="none"/>`;for(let k=0;k<6;k++)s+=`<ellipse cx="${x}" cy="${y-3}" rx="2.4" ry="4" transform="rotate(${k*60} ${x} ${y})" fill="${i%2?sun:mid}" opacity=".94"/>`}}
for(let i=0;i<4;i++)s+=`<path d="M-4-1Q-1-1 0 1Q1-2 4-2" fill="none" stroke="${base}" transform="translate(${wide?233+i*10:43+i*7} ${wide?31+Math.sin(i)*6:46+Math.sin(i)*5}) scale(${.65+rnd()*.55})"/>`
return s+'</svg>'}
const samples=[
['街角那家会跑的面包店','小麦','现代都市','轻喜剧','早上七点，小麦拎着空篮子到了街角。昨天还在这里的面包店，只留下一块写着「往前走」的小黑板。','沿着粉笔画的箭头走过两条街，她终于在桥头看见了熟悉的红条纹雨篷。','面包店真的长了轮子。店主打开车窗，把第一盘烤好的牛角包摆在窗台上。','“今天搬来桥边？”','“今天轮到桥边。明天去车站，后天去公园。”','小麦递上篮子。篮底压着一张新画的街区地图，每个路口都留了一个空圈。','店主在桥头的位置盖上一枚面包印章，又从抽屉里找出一支铅笔。','“能帮忙画条去图书馆的路吗？”','“可以。条件是每周三给我留一个靠窗的位置。”','店主探头望了一眼车厢里唯一的小凳，郑重地把它搬到了窗前。'],
['没有刻度的钟楼','阿墨','架空','奇遇','阿墨抵达岛上的第一天，就发现钟楼只有一根指针。','早市收摊，指针指向面馆。渔船归港，它又转向码头。','后来他才知道，指针总朝着全岛最热闹的地方。','那天傍晚，指针悄悄转向他刚开张的书铺。'],
['竹林里的风筝铺','青竹','古风','游记','青竹循着一缕红线走进山谷，在溪边找到一座挂满纸鸢的木屋。','铺主请她挑一只带走。她挑了最小的燕子，收起线轴，走上山岗。','风从谷底升起，纸燕的影子掠过一排新栽的茶树。'],
['寄给北岸的明信片','小舟','书信','日常','北岸的朋友，今天我终于从南岸看清了你说的那棵树。','我画下它在水里的倒影，寄出时才发现，邮票正好落在树梢。','等你回信，请告诉我那只邮票上的鸟飞到哪里了。'],
['码头的蓝色长椅','阿岚','旅行','海边','阿岚给码头的旧长椅刷了一层蓝漆，立好小心油漆的牌子。','第二天，牌子旁边多了一行小字，问能不能再刷一张。','她抬头一看，长椅上坐满了看海的人。'],
['操场上的纸飞机','小禾','校园','日常','午休前，小禾在操场边捡到一架纸飞机，机翼上写着一道算术题。','她把答案写在背面，朝走廊轻轻一掷。','放学时，窗台上停了整整一排等着批改的纸飞机。']
].map(([title,who,a,b,...p],id)=>({id,title,who,a,b,body:p.join(String.fromCharCode(10,10)),fav:id===0||id===2,progress:0}))
const samplePrompts=[
{title:'流动的早餐店',body:'写一段街区早餐车的故事。用一张手绘地图串起三处停靠点，让顾客在最后一站认出彼此。'},
{title:'倒着走的时钟',body:'想象一天里有一小时会倒着流动，描写钟表匠在这一小时里看到的街景。'},
{title:'从岛上寄来的画',body:'用两封短信写一次交换风景画的经历，让第二封信解开第一幅画里的谜题。'},
{title:'操场边的小发明',body:'写两位同学用纸和竹片制作测风仪的过程，以第一次试飞结束。'}]
