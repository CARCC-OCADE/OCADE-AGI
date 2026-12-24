// What the maker tells the person, in Hindi too. It stays in this file, which is fetched only when something is made, so the
// app itself starts no slower. {0} stands for a name, a number or the person's own words. Other languages: the app translates.
const HI = {
  'Stopped.': 'रोक दिया गया।',
  'A part that this needs could not be loaded. Check your connection and try again.': 'इसके लिए ज़रूरी एक हिस्सा लोड नहीं हो सका। अपना कनेक्शन जाँचें और फिर कोशिश करें।',
  'The fonts could not be loaded. Check your connection and try again.': 'फ़ॉन्ट लोड नहीं हो सके। अपना कनेक्शन जाँचें और फिर कोशिश करें।',
  'This size is too large for a browser.': 'यह आकार ब्राउज़र के लिए बहुत बड़ा है।',
  'This browser cannot write video files. Try a current Chrome, Edge or Safari, or play it here.': 'यह ब्राउज़र वीडियो फ़ाइल नहीं बना सकता। नया Chrome, Edge या Safari आज़माएँ, या इसे यहीं चलाएँ।',
  'This browser cannot write sound, so the video is silent.': 'यह ब्राउज़र आवाज़ नहीं लिख सकता, इसलिए वीडियो बिना आवाज़ का है।',
  'This browser cannot write the most common kind of MP4. The file plays in browsers, but perhaps not in every player.': 'यह ब्राउज़र सबसे आम तरह का MP4 नहीं बना सकता। फ़ाइल ब्राउज़र में चलती है, पर शायद हर प्लेयर में नहीं।',
  'This device does not have enough memory for this. Try a smaller size.': 'इस डिवाइस में इसके लिए काफ़ी मेमोरी नहीं है। छोटा आकार आज़माएँ।',
  'This picture is made of pixels, so it can be saved as PNG but not as SVG.': 'यह चित्र पिक्सेल से बना है, इसलिए PNG में सहेजा जा सकता है, SVG में नहीं।',
  'A film of several scenes cannot be saved as SVG.': 'कई दृश्यों की फ़िल्म SVG में नहीं सहेजी जा सकती।',
  'The video would be {0} seconds long. The longest is {1} seconds.': 'वीडियो {0} सेकंड लंबा होगा। ज़्यादा से ज़्यादा {1} सेकंड हो सकते हैं।',
  'This could not be made, even after two repairs. Say it in other words, or ask for something simpler.': 'दो बार सुधारने के बाद भी यह नहीं बन सका। दूसरे शब्दों में कहें, या कुछ आसान माँगें।',
  'Nothing was changed: the answer had no code in it. Say it in other words.': 'कुछ नहीं बदला: जवाब में कोड नहीं था। दूसरे शब्दों में कहें।',
  'Scene {0} is missing: {1} It could not be made, even after two repairs.': 'दृश्य {0} नहीं है: {1} दो बार सुधारने के बाद भी वह नहीं बन सका।',
  'The music is missing. It could not be made, even after two repairs.': 'संगीत नहीं है। दो बार सुधारने के बाद भी वह नहीं बन सका।',
  '“{0}” could not be read as a picture.': '“{0}” चित्र की तरह नहीं पढ़ा जा सका।',
  '“{0}” could not be read. The file may be damaged, or it is not a video.': '“{0}” नहीं पढ़ा जा सका। फ़ाइल ख़राब हो सकती है, या वह वीडियो नहीं है।',
  'There is no picture in “{0}”.': '“{0}” में कोई चित्र नहीं है।',
  'This browser cannot open the kind of video in “{0}”. Try another browser, or save it as MP4 first.': 'यह ब्राउज़र “{0}” जैसा वीडियो नहीं खोल सकता। दूसरा ब्राउज़र आज़माएँ, या पहले उसे MP4 में सहेजें।',
  'Some text is hard to read.': 'कुछ लेख पढ़ना मुश्किल है।', 'A part of it is empty.': 'इसका एक हिस्सा खाली है।', 'Some text reaches over the edge.': 'कुछ लेख किनारे से बाहर जाता है।', 'Some texts overlap.': 'कुछ लेख एक-दूसरे पर हैं।',
  'Some text is small.': 'कुछ लेख छोटा है।', 'Some text disappears quickly.': 'कुछ लेख जल्दी गायब हो जाता है।', 'Nothing moves in it.': 'इसमें कुछ नहीं हिलता।', 'Some movement may jump.': 'कुछ हरकत में झटका हो सकता है।', 'It has no sound that can be heard.': 'इसमें सुनाई देने वाली आवाज़ नहीं है।'
}
export const said = (text, ...values) => ((document.documentElement.lang === 'hi' && HI[text]) || text).replace(/\{(\d)\}/g, (_, i) => values[i])
