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
['大小姐今天也在努力作恶','王也','现代豪门','轻喜剧','入夜后，花房里还亮着一盏小灯。','你推开玻璃门的时候，王也正蹲在一盆薄荷旁，拿铅笔给叶片上挂着的小牌子改名字。','“你给它起了什么名字？”','“明天再说。”','你以为他在敷衍，弯下腰去看。小木牌上端端正正写的就是这四个字。','旁边一盆迷迭香叫作不想开会，再远一点的柠檬树叫作提前下班。','你忍住笑，把手里的日程表卷起来轻轻敲了一下花架。','“既然你这么有空，明早七点帮我把这些花都搬到楼上去。”','他抬头看你，问要搬到哪间办公室。','“会议室。尤其是那盆迷迭香，我想让它替我发言。”','窗外的雨声渐渐密了。他摘下一枝薄荷，用纸包好递给你。','“那这一枝呢？”','“带回去。今晚剩下的事，就按它的名字办。”'],
['月亮落在旧站台','陆沉','都市','重逢','末班车驶离后，整座车站只剩下检票口旁的一盏灯。','你认得那把伞。十年前的夏天，伞柄上还没有那道细细的裂纹。','“等很久了吗？”','他摇了摇头，把伞向你这边移了几寸。','“刚好赶上月亮出来。”'],
['青山不问归期','沈砚','古风','游记','山里刚下过一场雨。竹叶上的水珠沿着斗笠滚下，打在摊开的信纸上。','你走过渡口，看见青石阶上坐着一个人。','他低头煮茶，身边还摆着一只空杯。','隔着水雾，你忽然想起那年临行前的约定。'],
['写给春天的第七封信','温言','书信','日常','这是今年的第七封信。','窗台那盆晚香玉终于抽出了新芽，我把第一片叶子的形状画在了信纸背面。','如果你回来的时候花已经开了，请记得沿着香气走。'],
['日落之前的约定','陈屿','旅行','海边','日落前十分钟，我们终于赶到了灯塔。','你从背包里摸出相机，他却先用双手比出了一个取景框。','那一刻，海面被风吹得像一整张金箔。'],
['雨停后见','许知远','校园','日常','屋檐上的水滴一颗接一颗落下来。','你听见有人从楼梯拐角喊你的名字。一辆单车正靠在香樟树下，后座仔细地盖了一件校服。']
].map(([title,who,a,b,...p],id)=>({id,title,who,a,b,body:p.join(String.fromCharCode(10,10)),fav:id===0||id===2,progress:0}))
const samplePrompts=[
{title:'反向攻略 · 腹黑拿捏',body:'暂停当前主线剧情，现代豪门 AU，轻松甜宠向。主角在某个清晨醒来，发现自己忘记了刚刚过去的一个月。请从周末的第一顿早餐写起，保留角色原本的说话习惯。'},
{title:'如果我们从未相遇',body:'生成一篇独立的平行世界番外。两人从未见过，在同一座城市里过着各自的生活。让他们因为一件遗失的物品产生交集。'},
{title:'一封没有寄出的信',body:'以角色的第一人称，写一封深夜里没有寄出的信。通过具体的小事呈现感情，结尾留白。'},
{title:'下雨天的便利店',body:'写一篇温暖的日常短篇，故事发生在一间二十四小时便利店，人物的对话自然克制。'}]

