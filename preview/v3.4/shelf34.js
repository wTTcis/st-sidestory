function book34(el,t,grid,compact,tags,excerpt){
 const key=String(t.id),n=/^v3story\d+$/.test(key)?+key.slice(7):[...key].reduce((v,k)=>(Math.imul(v,31)+k.codePointAt(0))>>>0,0)
 const base=['#a66b72','#526f8d','#51776b','#857197','#a27855','#547b83','#786d61','#455f58'][n%8]
 const hue=prefs.ink34==='custom'&&/^#[0-9a-f]{6}$/i.test(prefs.custom34)?prefs.custom34:base
 const shade=prefs.ink34==='auto'?base:prefs.ink34==='custom'?hue:'color-mix(in srgb,'+base+' 78%,var(--tint))'
 el.css('--shade34',shade)
 const mode=prefs.cover||'minimal'
 const words=t.content.length.toLocaleString('en-US')+' 字'
 const info=[t.character,day33(t),prefs.words?words:'',prefs.model?t.model:''].filter(Boolean)
 const cover=$('<div class="cover33" aria-hidden="true">')
 if(mode==='minimal'||mode==='solid'){
  cover.addClass('plain34').toggleClass('spine34',!prefs.noSpine)
  if(mode==='minimal')cover.html(motif34(t))
 }else if(mode==='avatar'&&/^data:image\/jpeg;base64,/.test(readPref('portrait-'+t.character,'')))cover.append($('<img alt="">').attr('src',readPref('portrait-'+t.character,'')))
 else if(mode!=='none')cover.html(cover33(t))
 const copy=$('<div class="copy33">')
 function text(cl,v){return $('<div>').addClass(cl).text(v)}
 const title=text('name33',t.title).attr('title',t.title)
 const lines=Number(prefs.lines34??1)
 if(grid){
  const top=$('<div class="author34">')
  if(mode!=='none')top.append(cover)
  top.append(text('who34',t.character||'未知'))
  copy.append(top,title,text('blurb34',excerpt))
  if(!prefs.noTags&&tags)copy.append('<div class="tags33">'+tags+'</div>')
  copy.append($('<div class="facts34">').append(text('count34',words),text('model34',t.model||day33(t)).attr('title',t.model||'')))
 }else if(compact){
  copy.append(title)
  if(lines)copy.append(text('blurb34',excerpt).css('-webkit-line-clamp',String(lines)))
  copy.append(text('meta34',[t.character,!prefs.noTags&&t.tags?.[0]?formatTagDisplay(t.tags[0]):'',words].filter(Boolean).join('  ·  ')),text('small34',t.model||day33(t)))
 }else{
  if(mode!=='none')el.append(cover)
  copy.append(title,text('sub33',info.join('  ·  ')))
  if(prefs.excerpt)copy.append(text('short33',excerpt))
  if(!prefs.noTags)copy.append('<div class="tags33">'+tags+'</div>')
 }
 el.append(copy)
}
function options34(){
 const area=$('<div class="options34"><label>图案配色<select class="ssb-select" id="shade34"><option value="theme">跟随主题</option><option value="auto">自动配色</option><option value="custom">自定义</option></select><input type="color" id="swatch34" aria-label="选择书封颜色"></label><label>紧凑列表摘要<select class="ssb-select" id="lines34"><option value="0">关闭</option><option value="1">一行</option><option value="2">两行</option></select></label></div>').insertAfter('#covers33')
 const picker=area.find('#swatch34').val(prefs.custom34||'#567883')
 picker.toggle(prefs.ink34==='custom')
 $('#shade34').val(prefs.ink34||'theme')
 $('#lines34').val(String(prefs.lines34??1))
 area.on('change','select,input',()=>{
  prefs.ink34=$('#shade34').val();prefs.lines34=+$('#lines34').val();prefs.custom34=picker.val()
  picker.toggle(prefs.ink34==='custom')
  writePref('view',prefs)
  if(!state.editingStory)renderStoriesPanel()
 })
}
