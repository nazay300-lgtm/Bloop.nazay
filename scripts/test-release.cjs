const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm');
const pkg=require('../package.json'),src=fs.readFileSync('renderer.js','utf8'),loader=fs.readFileSync('Bloop-Download.cmd','utf8');
const start=src.indexOf('const BLOOP_RELEASES = ['),end=src.indexOf('function renderReleaseHistory()',start);
const result=vm.runInNewContext(src.slice(start,end)+';({releases:BLOOP_RELEASES,publicVersion:publicBloopVersion("2.0.7")})');
assert.equal(result.releases.length,2);assert.equal(result.releases[0].build,pkg.version);assert.equal(result.publicVersion,'1.0');
assert(loader.includes('/releases/latest')&&loader.includes('Get-FileHash')&&loader.includes('SHA256')&&loader.includes('Start-Process'));assert(!/ExecutionPolicy|EncodedCommand|WindowStyle Hidden/i.test(loader));assert(loader.split(/\r?\n/).every(x=>x.length<8191));assert(fs.existsSync('glacial-shimmer.svg')&&fs.existsSync('glacial-edge-light.svg'));console.log('Official release and downloader source contracts OK');
