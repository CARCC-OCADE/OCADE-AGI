// What the board says aloud, and the words of ready boards. They hold what people wrote, so they never pass the app's
// translator (it may ask an online model); Hindi is here, other languages hear English.
const HI = {
  'Sticky note': 'स्टिकी नोट', Text: 'लेख', Picture: 'तस्वीर', Section: 'खंड', Drawing: 'ड्रॉइंग', Rectangle: 'आयत', 'Rounded rectangle': 'गोल कोनों वाला आयत', Circle: 'वृत्त', Diamond: 'हीरा', Triangle: 'त्रिभुज', Hexagon: 'षट्भुज', Star: 'तारा',
  '{0}, empty': '{0}, खाली', 'open space': 'खाली जगह', 'Connector from {0} to {1}': '{0} से {1} तक जोड़ने वाली रेखा', '{0}, selected': '{0}, चुना गया', '{0} items selected': '{0} आइटम चुने गए', '{0} added': '{0} जोड़ा गया', '{0}, made clean': '{0}, साफ़ बनाया गया',
  '1 item deleted': '1 आइटम हटाया गया', '{0} items deleted': '{0} आइटम हटाए गए', '1 item copied': '1 आइटम कॉपी किया गया', '{0} items copied': '{0} आइटम कॉपी किए गए', '1 item pasted': '1 आइटम चिपकाया गया', '{0} items pasted': '{0} आइटम चिपकाए गए', '1 connector added': '1 जोड़ने वाली रेखा जोड़ी गई', '{0} connectors added': '{0} जोड़ने वाली रेखाएँ जोड़ी गईं',
  Grouped: 'समूह बना', Ungrouped: 'समूह टूटा', 'The board is empty': 'बोर्ड खाली है', 'Nothing selected': 'कुछ नहीं चुना', 'Nothing to undo': 'पूर्ववत करने को कुछ नहीं', 'Nothing to redo': 'फिर से करने को कुछ नहीं', 'Drag from one item to another to connect them': 'जोड़ने के लिए एक आइटम से दूसरे तक खींचें',
  'Undo: {0}': 'पूर्ववत: {0}', 'Redo: {0}': 'फिर से: {0}', '{0} tool': '{0} टूल', 'Board {0}, 1 item': 'बोर्ड {0}, 1 आइटम', 'Board {0}, {1} items': 'बोर्ड {0}, {1} आइटम',
  Select: 'चुनें', Pen: 'पेन', Shape: 'आकृति', Connector: 'जोड़ने वाली रेखा', Eraser: 'रबर', 'Move the board': 'बोर्ड खिसकाएँ',
  Move: 'खिसकाना', Resize: 'आकार बदलना', Turn: 'घुमाना', Draw: 'बनाना', Erase: 'मिटाना', Delete: 'हटाना', Duplicate: 'प्रति बनाना', Paste: 'चिपकाना', Group: 'समूह बनाना', Ungroup: 'समूह तोड़ना', Connect: 'जोड़ना', 'Move connector': 'रेखा खिसकाना', 'Make it clean': 'साफ़ आकृति बनाना', 'Edit text': 'लेख बदलना', Add: 'जोड़ना', 'Add connected item': 'जुड़ा आइटम जोड़ना',
  'To the front': 'सबसे आगे लाना', 'To the back': 'सबसे पीछे भेजना', Colour: 'रंग', Fill: 'भराव', 'Line width': 'रेखा की मोटाई', 'Text size': 'अक्षरों का आकार', Arrows: 'तीर', 'Line up': 'सीध में लाना', 'Changes from another tab': 'दूसरे टैब के बदलाव',
  // ready boards
  'My week': 'मेरा हफ़्ता', 'This week': 'इस हफ़्ते', 'Most important': 'सबसे ज़रूरी', 'Call or write to': 'फ़ोन या संदेश', 'What should we do?': 'हमें क्या करना चाहिए?', 'First choice': 'पहला विकल्प', 'Second choice': 'दूसरा विकल्प',
  'Good about it': 'इसमें अच्छा', 'Not so good': 'इतना अच्छा नहीं', 'What it costs': 'खर्च', 'My choice and why': 'मेरा चुनाव और कारण', 'Decide by': 'फ़ैसला कब तक', 'Our trip': 'हमारी यात्रा', 'Before we go': 'जाने से पहले', 'Book tickets': 'टिकट बुक करें', 'Find a place to stay': 'ठहरने की जगह ढूँढें', 'Check documents': 'कागज़ात जाँचें',
  'Pack': 'सामान', 'Clothes': 'कपड़े', 'Chargers': 'चार्जर', 'Medicine': 'दवाइयाँ', 'Money': 'पैसे', 'Budget': 'बजट', 'Day': 'दिन', 'Morning': 'सुबह', 'Evening': 'शाम', 'Topic': 'विषय', 'Main idea': 'मुख्य विचार', 'Example': 'उदाहरण', 'Hard part': 'कठिन भाग', 'How it links': 'यह कैसे जुड़ता है', 'Where I use it': 'इसे कहाँ काम में लूँ', 'Ask myself': 'खुद से पूछूँ', 'What is it?': 'यह क्या है?', 'Why does it matter?': 'यह क्यों ज़रूरी है?', 'Can I explain it?': 'क्या मैं समझा सकता/सकती हूँ?'
}
/** The text in the app's language; {0} and {1} are filled with the values. */
export const words = (text, ...values) => ((document.documentElement.lang === 'hi' && HI[text]) || text).replace(/\{(\d)\}/g, (m, i) => values[i])
/** One or many: words for 1 and for n. */
export const counted = (n, one, many, ...rest) => words(n === 1 ? one : many, ...rest, n)
