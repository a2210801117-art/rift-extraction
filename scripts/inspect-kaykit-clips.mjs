import fs from 'node:fs';

for (const file of process.argv.slice(2)) {
  const bytes = fs.readFileSync(file);
  let offset = 12, json;
  while (offset + 8 <= bytes.length) {
    const length = bytes.readUInt32LE(offset), type = bytes.readUInt32LE(offset + 4);
    offset += 8;
    if (type === 0x4e4f534a) { json = JSON.parse(bytes.toString('utf8', offset, offset + length)); break; }
    offset += length;
  }
  if (!json) throw new Error(`GLB JSON chunk not found: ${file}`);
  const nodes = json.nodes || [];
  for (const animation of json.animations || []) {
    if (!/^Dodge_Forward$|^Dodge_Backward$|^Spellcast_Long$|^Throw$|^2H_Melee_Attack_Stab$/.test(animation.name)) continue;
    const targets = [...new Set((animation.channels || []).map((channel) => {
      const node = nodes[channel.target.node];
      return `${node?.name || channel.target.node}.${channel.target.path}`;
    }))];
    console.log(JSON.stringify({ file, clip: animation.name, channels: targets }));
  }
}
