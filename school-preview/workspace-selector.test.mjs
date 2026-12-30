import test from "node:test";
import assert from "node:assert/strict";
import {isWorkspaceChooser,mayChooseWorkspace,workspaceUniversity,workspaceSchool} from "./workspace-selector.mjs";
const staging={production:false,schoolOriginalInterfaceEnabled:true};
test("root always chooses, explicit university and existing deep links bypass chooser",()=>{
  const site="https://medstep-staging.zeynmuhammed97.workers.dev";
  assert.equal(isWorkspaceChooser(new URL(site+"/")),true);
  assert.equal(isWorkspaceChooser(new URL(site+"/index.html")),true);
  assert.equal(isWorkspaceChooser(new URL(site+workspaceUniversity)),false);
  assert.equal(isWorkspaceChooser(new URL(site+"/?view=quizzes")),false);
  assert.equal(isWorkspaceChooser(new URL(site+workspaceSchool)),false);
});
test("selector checks server eligibility and current verified identity; no user IDs or preferences sent",async()=>{
  const user={emailVerified:true,getIdToken:async()=>"synthetic-token"};
  const auth={currentUser:user};let calls=0;
  const fetcher=async(path,opts)=>{calls++;assert.equal(path,"/api/student/school/workspace-access");assert.equal(opts.headers.Authorization,"Bearer synthetic-token");assert.equal(opts.method,"GET");return Response.json({allowed:true});};
  assert.equal(await mayChooseWorkspace({auth,user,staging,fetcher}),true);
  assert.equal(await mayChooseWorkspace({auth,user,staging:{...staging,production:true},fetcher}),false);
  assert.equal(await mayChooseWorkspace({auth,user,staging:{production:false},fetcher}),false);
  assert.equal(await mayChooseWorkspace({auth,user:null,staging,fetcher}),false);
  assert.equal(await mayChooseWorkspace({auth,user,staging,fetcher:async()=>new Response("",{status:403})}),false);
  assert.equal(await mayChooseWorkspace({auth,user,staging,fetcher:async()=>{auth.currentUser=null;return Response.json({allowed:true});}}),false);
  assert.equal(calls,1);
});
