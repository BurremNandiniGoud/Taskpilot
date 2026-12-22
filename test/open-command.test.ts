import test from "node:test";
import assert from "node:assert/strict";
import {openCommand,publicAddress} from "../web/open-command.ts";
import {installedName} from "../server/agent/windows.ts";
import {requestedCourse} from "../web/launch.ts";

test("class instructions accept course titles, codes and abbreviations",()=>{
  for (const [request,course] of [
    ["Open google classroom and view my cn classroom","cn"],
    ["Open CS306L_CN_Fall2026 class","CS306L_CN_Fall2026"],
    ["Open the class called 2026 Compilers","2026 Compilers"],
    ["Please open my OS class in Google Classroom","OS"],
    ["Go to Classroom and then find my DSE course","DSE"],
    ["Open 'Machine Learning' in Classroom","Machine Learning"],
    ["Open Google Classroom and check for CN class and open it","CN"]
  ]) {
    assert.equal(requestedCourse(request),course);
    assert.equal(openCommand(request),undefined);
  }
  assert.equal(requestedCourse("Open ISL",true),"ISL");
  assert.equal(requestedCourse("Open ISL"),undefined);
  for (const input of ["Open Google Classroom","Open Classroom assignments","Open YouTube",
    "Open Gmail","Search Google for history","Open python.org"])
    assert.equal(requestedCourse(input,true),undefined);
});

test("general opener recognizes website addresses and keeps path case",()=>{
  assert.deepEqual(openCommand("Please open https://Example.org/SomePage?q=ABC#Hi"),
    {kind:"url",url:"https://example.org/SomePage?q=ABC#Hi"});
  assert.equal(publicAddress("python.org"),"https://python.org/");
  for(const bad of ["javascript:alert(1)","file:///c:/private","127.0.0.1","abc.local","http://a.com",
    "https://user@example.org","example.org:1234","https://example.org\\@evil.com"])
    assert.equal(publicAddress(bad),undefined);
});
test("unlisted names use a local lookup without hijacking browser tasks",()=>{
  assert.deepEqual(openCommand("Open VS Code"),{kind:"lookup",name:"VS Code",desktop:false});
  assert.equal(installedName("VS Code"),"Visual Studio Code");
  assert.throws(()=>installedName("Notepad; exit"));
  assert.equal(openCommand("Open GitHub desktop app")?.kind,"lookup");
  assert.equal(openCommand("Open Gmail")?.kind,"directory");
  for(const request of ["Open google classroom and view my CN classroom","Open YouTube and play a song","Open Google and search for math","Open YouTube"])
    assert.equal(openCommand(request),undefined);
});
