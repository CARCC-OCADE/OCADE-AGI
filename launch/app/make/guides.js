// How a scene should look, in ten styles. The model chooses one by its line in `good` and then reads its text and its scene.
// All of it is written by us for OCADE. The scenes are real: make.spec.js runs every one and checks its frames.
import clean from './scenes/clean.js' with { type: 'text' }
import product from './scenes/product.js' with { type: 'text' }
import numbers from './scenes/numbers.js' with { type: 'text' }
import title from './scenes/title.js' with { type: 'text' }
import watercolour from './scenes/watercolour.js' with { type: 'text' }
import paper from './scenes/paper.js' with { type: 'text' }
import drawing from './scenes/drawing.js' with { type: 'text' }
import space from './scenes/space.js' with { type: 'text' }
import map from './scenes/map.js' with { type: 'text' }
import social from './scenes/social.js' with { type: 'text' }

export const GUIDES = {
  clean: { scene: clean, good: 'explains how something works, step by step; use it when nothing else fits better',
    text: 'A nearly white ground, dark text, one accent colour. One thing appears at a time and stays; lines join what belongs together. Simple outline drawings, no decoration. The eye always knows where to look next.' },
  product: { scene: product, good: 'shows one thing to buy or use, large, with one promise',
    text: 'The thing takes at least half the picture and is lit from one side, with a soft shadow under it. A warm ground of two near colours. One short promise in a large serif, one fact below. It moves slowly and little; a light passes over it once. Use the person\'s own picture from DATA when there is one, and never draw a real brand\'s product or logo from memory.' },
  numbers: { scene: numbers, good: 'one to five figures: results, growth, comparisons',
    text: 'The most important figure is the largest thing and counts up to its exact value. Bars start at zero and keep true proportions. Only the bar that matters has the strong colour. Every bar has its value and its name. Say in one line what the figures mean.' },
  title: { scene: title, good: 'an opening, a chapter or an end card: words alone',
    text: 'One line in a very large serif, set to the left, much empty space. The lines rise into place from behind a hidden edge. A dark, deep ground, warm letters, one short stroke of a second colour. After that it rests: only a faint light still moves.' },
  watercolour: { scene: watercolour, good: 'nature, poems, calm moods, greetings',
    text: 'Rough white paper. Every shape is made of about nine see-through layers with wandering edges, multiplied over each other, and spreads slowly from its middle. Few, soft colours; let the paper show. Words by hand, dark blue instead of black. No straight edges and no outlines.' },
  paper: { scene: paper, good: 'stories, children, fairy tales, friendly news',
    text: 'Flat pieces of coloured paper with crooked, straight cuts and small shadows, the front ones darker and larger. Hills, waves and clouds slide in from below. Movement goes in small jerks, eight times a second, as if moved by hand. No outlines, no gradients inside a piece.' },
  drawing: { scene: drawing, good: 'ideas, sketches, how to build something, a personal tone',
    text: 'A pen draws the thing in front of our eyes, one line after another, in the order a hand would. Dark ink on warm white, lines that tremble a little. One spot of colour as loose strokes behind it, only when the drawing is done. Words by hand.' },
  space: { scene: space, good: 'real depth: places, buildings, objects from all sides',
    text: 'Simple solid shapes, light materials, one warm sun with soft shadows and gentle light from around. The camera moves slowly in one direction and never shakes. The ground has the colour of the sky. Words stand still on a flat layer in front, over a calm part of the picture.' },
  map: { scene: map, good: 'journeys, places, news with a where',
    text: 'Land nearly white, sea pale, borders thin and grey: the map stays quiet. One strong colour for the route and the places. The route draws itself; a place gets its name when the line arrives. Show only the part of the world that is needed. Take positions of real places as longitude and latitude, only where you are sure.' },
  social: { scene: social, good: 'a short clip for a phone that works without sound',
    text: 'Tall first. The first second must stop the thumb: a strong colour and three words. One short line at a time, very large and heavy, changing on a steady beat. Keep the top tenth and the bottom fifth free of words, where the app puts its buttons. Everything important is also written, because many watch without sound.' }
}
