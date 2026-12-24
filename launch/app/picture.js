// A smaller copy of a picture on a canvas. Drawing it again also drops what a camera hides in it, such as the place.
export async function smallCopy(file, side) {
  const picture = await createImageBitmap(file)
  const scale = Math.min(1, side / Math.max(picture.width, picture.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(picture.width * scale))
  canvas.height = Math.max(1, Math.round(picture.height * scale))
  canvas.getContext('2d').drawImage(picture, 0, 0, canvas.width, canvas.height)
  picture.close()
  return canvas
}
export async function jpeg(canvas) {
  const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', .8))
  if (!blob) throw new Error('no picture')
  return blob
}
