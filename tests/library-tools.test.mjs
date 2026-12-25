import test from 'node:test';
import assert from 'node:assert/strict';
import { adjacentStories, readingOrder, statusFor, uniqueTitle } from '../library-tools.js';
import { findCapture, sourceOf } from '../capture.js';
import { fingerprint } from '../stories.js';

test('同一角色递增，兼容半角后缀和空白，章节数字与其他角色互不影响',()=>{
    const books=['夜 雨','夜 雨（2）','夜 雨(4)','夜 雨 第2章'].map((title,i)=>({id:'book'+i,character:'角色A',title}));
    assert.equal(uniqueTitle(books,'夜　雨','角色Ａ'),'夜　雨（5）');
    assert.equal(uniqueTitle(books,'夜 雨（2）','角色a'),'夜 雨（5）');
    assert.equal(uniqueTitle(books,'夜 雨','角色B'),'夜 雨');
    assert.equal(uniqueTitle(books,'夜 雨 第3章','角色A'),'夜 雨 第3章');
    assert.equal(uniqueTitle(books,'夜 雨','角色A','book0'),'夜 雨');
    assert.equal(books[0].title,'夜 雨');
});

test('时间相同时读序按编号稳定，边界和未命中不跳转，不改变原书架',()=>{
    const rows=[{id:'c',timestamp:15},{id:'b',timestamp:7},{id:'a',timestamp:7}];
    const ordered=readingOrder(rows);
    assert.deepEqual(ordered.map(x=>x.id),['a','b','c']);
    assert.deepEqual(rows.map(x=>x.id),['c','b','a']);
    assert.deepEqual(adjacentStories(ordered,'b'),{previous:rows[2],next:rows[0]});
    assert.deepEqual(adjacentStories(ordered,'unknown'),{previous:null,next:null});
    assert.equal(adjacentStories(ordered,'a').previous,null);
    assert.equal(adjacentStories(ordered,'c').next,null);
    assert.equal(statusFor({scrollProgress:1}),'reading');
    assert.equal(statusFor({scrollProgress:1,readStatus:'unread'}),'unread');
    assert.equal(statusFor({scrollProgress:0,readStatus:'read'}),'read');
});

test('相同时间的不同楼层不合并，消息编号优先，群聊与单聊及匿名聊天分别识别',()=>{
    const first={send_date:'相同时间',mes:'正文'};
    const next={...first};
    const ctx={name2:'甲',chatId:'same',chat:[first,next]};
    const a=sourceOf(ctx,0,first), b=sourceOf(ctx,1,next);
    assert.notEqual(a.key,b.key);
    ctx.chat.unshift({is_user:true,send_date:'相同时间'});
    assert.equal(a.key,sourceOf(ctx,1,first).key);
    assert.equal(b.key,sourceOf(ctx,2,next).key);
    assert.notEqual(a.key,sourceOf({...ctx,groupId:0},1,first).key);
    const saved={...first,extra:{message_id:0}};
    assert.equal(sourceOf(ctx,1,saved).key,sourceOf(ctx,1,{...saved,send_date:'变动'}).key);
    assert.notEqual(a.key,sourceOf(ctx,1,saved).key);
    const anon={...ctx,chatId:''};
    assert.equal(sourceOf(anon,1,first).key,sourceOf(anon,1,first).key);
    assert.notEqual(sourceOf(anon,1,first).key,sourceOf({...anon,chat:anon.chat.slice()},1,first).key);
});

test('去重同时核对来源和实际全文，旧记录、摘要相同和待存均有明确行为',async()=>{
    const source={key:'one'}, content='重复正文';
    const meta={id:'one',sourceKey:source.key,digest:fingerprint(content)};
    const book={title:'原题',ssbSource:source,content};
    const lib={catalog:()=>[meta],pending:new Map(),detail:async()=>book};
    assert.equal(await findCapture(lib,source,content),meta);
    assert.equal(await findCapture(lib,{key:'other'},content),null);
    book.content='内容已修改';
    assert.equal(await findCapture(lib,source,content),null);
    delete book.ssbSource;
    book.content=content;
    assert.equal(await findCapture(lib,source,content),null);
    lib.pending.set('pending',{kind:'body',value:{...book,ssbSource:source}});
    assert.deepEqual(await findCapture(lib,source,content),{pending:true,title:'原题'});
});
