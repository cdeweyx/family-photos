import { createHash } from 'node:crypto'
import { lstat, readFile, realpath } from 'node:fs/promises'
import { resolve } from 'node:path'

// Only the reviewed fictional illustrations, silent clips and README images, by Git blob ID and exact path.
const approved = new Map([
  ['docs/readme/cover.webp', '3046055d071745b9d3720f3b382a839558677db0'],
  ['docs/readme/cover-dark.webp', '58abe0847570876052604b0d4ccca520e9e06583'],
  ['docs/readme/viewer.webp', '6be1aed7a770031d573c670a507618645e2401e0'],
  ['demo/media/baking.jpg', '1313ac639caa505ee9b790e25ecc89e0aa098614'],
  ['demo/media/band.jpg', 'c08d4c1ad46638932996dba60233cd512823a7f5'],
  ['demo/media/band.mp4', 'bffc78dd90dd5fff92958329574922bd795bc9a7'],
  ['demo/media/bath.jpg', '14021bd58ff922e803a60ba01bb2d742a1218c0e'],
  ['demo/media/birthday.jpg', 'dfc7652068804ee9b22f4d879bc60dd82c002679'],
  ['demo/media/birthday.mp4', '0a3b3a22e5616c5919cec64312e048d9a42fd7c3'],
  ['demo/media/candles.jpg', 'd25e347a1d74ae92a64a70e789c25ea039132132'],
  ['demo/media/castle.jpg', '9b146d0caf02c7a143817999b0831090b92f007b'],
  ['demo/media/catchday.jpg', 'e5ea4be0c4cf0456245add3ca81e8887547769f9'],
  ['demo/media/crabs.jpg', '6c7af51921939626704c2d5b514ed5756fd1e610'],
  ['demo/media/dance.jpg', '09c9b7504971ece3671f284f2324621742963f6e'],
  ['demo/media/dive.jpg', '2f1d0eee4875f892d09263f9dba0429dddaa8203'],
  ['demo/media/downpour.jpg', '446ec2e66ceee189d373f9adf08b0869f6c97459'],
  ['demo/media/feast.jpg', '17dd48f806d5e794d7cb239a03e1c21bf5f1f85a'],
  ['demo/media/fireflies.jpg', 'a6340daf4adbab6d10830bfbb0fcd74a394557a4'],
  ['demo/media/float.jpg', '685d62de23b54cbc1aeb0e1b2aef53691780ecdb'],
  ['demo/media/float.mp4', '5e83363d12d3bc604402cc4e6704d0d992db1b41'],
  ['demo/media/fort.jpg', '2d51086ee60786231657284c0359d98006779ee8'],
  ['demo/media/hamper.jpg', 'c72c6a506feb18a1e34f455be35a573f97390f55'],
  ['demo/media/harvest.jpg', 'd081dc67b16e961be9364c0ebb7d6cae20c53b59'],
  ['demo/media/height.jpg', 'ab17197143a06afe930c5c190128d89e89f51761'],
  ['demo/media/jam.jpg', '1844e6c0b61ec59acc4cc1448c263def30352e6b'],
  ['demo/media/jump.jpg', 'b43fb8edc010dedace1b87a4214c90cb022fdff2'],
  ['demo/media/jump.mp4', 'f2f704fc5f6d2b3ee48e81c142451c8cc9ec2bcb'],
  ['demo/media/kite.jpg', 'c7b740e8c54835d56bf55cc336728be4ae739edf'],
  ['demo/media/kite.mp4', 'bed12778db980d67a19696960c317620be5aa5bc'],
  ['demo/media/lanterns.jpg', 'a17ef5e3da9c94d54c0dc7d8b20eb2685860e4d2'],
  ['demo/media/lullaby.jpg', 'ed2df41bca1ac7f6baf38ce9b2d1fabefbfdcd87'],
  ['demo/media/masks.jpg', '2c75fb4e66399d82b184ec4cb8117bc9a1ec18cb'],
  ['demo/media/newborn.jpg', '128ae8ae786c4e98385ba6847ce4bd95ec2af3f4'],
  ['demo/media/parade.jpg', 'db9b194f1cff1365ab22d3834715cd5f50108be6'],
  ['demo/media/peaches.jpg', '78b15242647cca7847b776d1680475852eaa87eb'],
  ['demo/media/petals.jpg', 'e4e8b60ebae852948b1a23242f2d6b18514f43b1'],
  ['demo/media/puppet.jpg', 'f8e2556dc9006c4962dcb8cd3b226e16061c69e6'],
  ['demo/media/race.jpg', 'de51b6716d086ce691e2f265b3b88324500acbd2'],
  ['demo/media/ride.jpg', '7bcdda1e6b655c2518ad0582596c07f75883ed48'],
  ['demo/media/roadtrip.jpg', 'eeb43310a67682dfcff0c8ffb3ae227d5a8106c2'],
  ['demo/media/seeds.jpg', 'c550f69fca787784e18dd360038045081d05d761'],
  ['demo/media/shell.jpg', '7bdf3b73ea8c66d0d2014db86a4e16b7946186cb'],
  ['demo/media/skates.jpg', '847c466af7a7d52bd69268284089303eeb413b85'],
  ['demo/media/sled.jpg', 'ef09404c922c7fbccb2bce319b026785aaf11441'],
  ['demo/media/sleeper.jpg', 'b17c0e808343c08d46bdc7d6a39a725cbf7b7c5a'],
  ['demo/media/springs.jpg', 'c8dfb50fcab42931799419400d61cde9eba52340'],
  ['demo/media/stall.jpg', 'a9d617ad8e2cad75c3070b51fdcef607a4ac2a4c'],
  ['demo/media/stars.jpg', 'c74a51f1a21a0b0ce7a5383a762165bf118d3932'],
  ['demo/media/steps.jpg', '62e2bfdcc9361bfe440e7e13c9ff925a65ffe925'],
  ['demo/media/toast.jpg', '54265b4878b17af1fac9c118a299494b846879af'],
  ['demo/media/trim.jpg', '373b943f62c827ef63d7dda0d0407b8202ea5802'],
])

export function approvedBlob(path: string, blob: string) {
  const expected = approved.get(path)
  return expected !== undefined && expected === blob
}

// Check the same buffer the build will resize and export, even with a dirty working tree.
export async function readArtwork(root: string, file: string) {
  const key = 'demo/media/' + file
  if (!approved.has(key)) throw new Error('Unapproved demo media path')
  const path = resolve(root, 'media', file)
  if (await realpath(path) !== path || !(await lstat(path)).isFile()) throw new Error('Refusing linked or non-file demo media')
  const bytes = await readFile(path)
  // Git hashes the blob header together with the file bytes.
  const blob = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex')
  if (!approvedBlob(key, blob)) throw new Error('Unapproved demo media bytes')
  return bytes
}
