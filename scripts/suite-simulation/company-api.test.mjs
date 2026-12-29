import {test} from "node:test";
import assert from "node:assert/strict";
import {companyWorker} from "../../packages/suite-host/company-api.mjs";

const config = {
  origin:"https://suite.example.test", company:"demo", token:"a".repeat(43),
  keys:{openai:"synthetic-openai",anthropic:"synthetic-anthropic",gemini:"synthetic-gemini"},
  models:{openai:["demo-a"],anthropic:["demo-b"],gemini:["demo-c"]},
};
const job={id:"example",company:"demo",provider:"openai",model:"demo-a",app:"mail",
  task:"classify",capability:"structured_output",prompt:"Synthetic example"};
function harness(given=job,approve=true){
  const sent=[];
  const transport=async(url,options)=>{
    assert.equal(url,config.origin+"/api/integration/company-ai");
    assert.equal(options.headers.Authorization,"Bearer "+config.token);
    assert(!options.body.includes("synthetic-openai"));
    const body=JSON.parse(options.body);
    sent.push(body);
    if(body.action==="take")return Response.json({job:given});
    if(body.action==="start")return Response.json({allowed:approve});
    return Response.json({ok:true});
  };
  return {sent,transport};
}
test("only the assigned provider receives the prompt, never the Suite token",async()=>{
  const {sent,transport}=harness();
  const worker=companyWorker(config,transport,async(url,options)=>{
    assert.equal(url,"https://api.openai.com/v1/responses");
    assert.equal(options.headers.authorization,"Bearer synthetic-openai");
    const body=JSON.parse(options.body);
    assert.equal(body.model,job.model);
    assert.equal(body.max_output_tokens,2048);
    assert.equal(body.tools,undefined);
    return Response.json({status:"completed",model:body.model,output:[{content:[{type:"output_text",text:"{}"}]}],
      usage:{input_tokens:10,output_tokens:2}});
  });
  assert.equal(await worker(),true);
  assert.deepEqual(sent.map(v=>v.action),["take","start","finish"]);
  assert.deepEqual(sent[2].usage,{input:10,output:2});
});
test("only the local loopback receives a local request and it has no vendor secret",async()=>{
  const {sent,transport}=harness({...job,provider:"local",model:"demo:latest"});
  const local={...config,keys:{},models:{local:["demo:latest"]},localBaseUrl:"http://127.0.0.1:11434/v1"};
  assert.throws(()=>companyWorker({...local,localBaseUrl:"https://example.test/v1"}));
  const worker=companyWorker(local,transport,async(url,options)=>{
    assert.equal(url,local.localBaseUrl+"/chat/completions");
    assert.equal(options.headers.authorization,undefined);
    return Response.json({model:"demo:latest",choices:[{finish_reason:"stop",message:{content:"{}"}}]});
  });
  assert.equal(await worker(),true);
  assert.equal(sent.at(-1).actual,"demo:latest");
});
test("only configured reasoning levels reach the provider",async()=>{
  const {sent,transport}=harness({...job,effort:"high"});
  const worker=companyWorker({...config,efforts:{"demo-a":["high"]}},transport,async(url,options)=>{
    assert.equal(JSON.parse(options.body).reasoning.effort,"high");
    return Response.json({model:job.model,status:"completed",output:[{content:[{type:"output_text",text:"{}"}]}]});
  });
  await worker();
  assert.equal(sent.at(-1).effort,"high");
  assert.equal(sent.at(-1).actual,job.model);
});
test("denied, mismatched and unsupported requests stop before a provider call",async()=>{
  for(const input of [{company:"other"},{model:"other"},{app:"other"},{task:"send"},{capability:"web_search"},{effort:"high"},{}]){
    const {transport}=harness({...job,...input},false);
    let count=0;
    const run=companyWorker(config,transport,async()=>{count++;throw Error()});
    await assert.rejects(run);
    assert.equal(count,0);
  }
});
test("a failed request is never retried and does not expose provider errors",async()=>{
  const {sent,transport}=harness();
  let count=0;
  const run=companyWorker(config,transport,async()=>{count++;throw Error("private provider details")});
  await run();
  assert.equal(count,1);
  assert.equal(sent.at(-1).failed,true);
  assert(!JSON.stringify(sent).includes("private provider details"));
  assert.equal(sent.at(-1).unbilled,undefined);
});
test("only a definitive refusal or a local failure releases a hold",async()=>{
  for (const status of [429,403,503,200]) {
    const {sent,transport}=harness();
    await companyWorker(config,transport,async()=>Response.json({},{status}))();
    assert.equal(sent.at(-1).failed,true);
    assert.equal(sent.at(-1).unbilled,status===403||status===429?true:undefined);
  }
  const {sent,transport}=harness({...job,provider:"local",model:"test"});
  await companyWorker({...config,keys:{},models:{local:["test"]},localBaseUrl:"http://127.0.0.1:18473/v1"},transport,async()=>{throw Error()})();
  assert.equal(sent.at(-1).unbilled,true);
});
