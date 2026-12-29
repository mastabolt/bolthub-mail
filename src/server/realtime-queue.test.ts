import { test } from 'vitest';
import assert from 'node:assert/strict';
import { createBoundedEventQueue } from './realtime-queue';
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
test('preserves order below the limit',async()=>{
 const received:number[]=[];const errors:string[]=[];
 const q=createBoundedEventQueue<number>(async n=>{received.push(n)},r=>errors.push(r),4);
 q.push(1);q.push(2);q.push(3);await tick();
 assert.deepEqual(received,[1,2,3]);assert.deepEqual(errors,[]);assert.equal(q.pending(),0);
});
test('an overloaded subscriber stops accepting work and closes once',async()=>{
 let release!:()=>void;const held=new Promise<void>(r=>release=r);
 const errors:string[]=[];const received:number[]=[];
 const q=createBoundedEventQueue<number>(async n=>{received.push(n);await held},r=>errors.push(r),3);
 q.push(1);await tick();q.push(2);q.push(3);q.push(4);q.push(5);
 assert.deepEqual(errors,['overflow']);assert.equal(q.pending(),3);
 release();await tick();assert.deepEqual(received,[1]);assert.equal(q.pending(),0);
});
test('an authorization error closes the stream rather than poisoning a promise chain',async()=>{
 const errors:string[]=[];let count=0;
 const q=createBoundedEventQueue<number>(async()=>{count++;throw new Error('fixture')},r=>errors.push(r));
 q.push(1);q.push(2);await tick();
 assert.deepEqual(errors,['delivery_error']);assert.equal(count,1);assert.equal(q.pending(),0);
});