# Options to remove, merge or hide

For the owner to decide. Nothing on this list has been changed. Checked in the app on branch `device-test/ux`, as a first-time
person on a phone and on a computer.

**Remove**: gone. **Merge**: the function stays, in one place. **Hide**: moves into one menu and the search (Ctrl+K).
The rule used: one main action on a screen, at most two others in sight.

## The ten that matter most

| # | Where | Now | Proposal | What is lost |
|---|---|---|---|---|
| 1 | Menu: Recipes and Skills | Two pages for "a job OCADE can repeat", with the same icon. Nobody can guess the difference | Merge into one page, **Saved jobs** | Nothing |
| 2 | Business, Study, Content, Image Studio, MADEE | Each has its own prompt box, all different; Study shows 9 buttons, Content 13, simple Image Studio 13 | Merge into the one composer (text, files, voice, send). Other buttons go in one menu | Nothing; some tools are one tap further |
| 3 | Settings | 24 sections. Several only repeat a page of the menu | Merge into about 8: General, Appearance, About you, Privacy and data, Account and plan, Offline, Notifications, Help | Nothing |
| 4 | Message box | Up to 9 controls beside the text | Keep attach, voice and send in sight; the rest in one "+" menu (in progress on `device-test/ui-system` for phones) | Nothing |
| 5 | Menu: Library | Saved answers. Starts empty, and its save button is hidden in the menu of an answer | Merge into Files as "Saved answers" | A page of its own |
| 6 | Control: Swarm switch | "Supervisor, Advisor and Monitor lead ten agents": a person cannot know when to use it | Remove the switch; OCADE decides by the size of the job | Forcing it by hand; uses 4 tasks, so OCADE must say so first |
| 7 | Settings, Control: Try two ways at once | Costs twice as much, and nobody can judge when it helps | Remove from settings; OCADE may offer it after a task failed | Always-on use |
| 8 | Apps: Computer tool servers | A list of program commands with "Nothing to set up" | Remove from the page | Reading which tools exist; the docs can list them |
| 9 | Connected devices | The same list in the menu, in Settings, and again in Control permissions | Merge: only the page in the menu | Nothing |
| 10 | Search and Filter in the menu | Two search boxes for the same chats | Merge: only Search | Filtering the list in place |

## Menu and top bar

| Where | Why | Proposal | What is lost |
|---|---|---|---|
| Online chat / Offline chat entries | The message box has the same switch | Merge: one entry, Chat | One tap for people who use both |
| Activity | Useful only when something went wrong | Merge into OCADE Control as "History" | Nothing |
| Permissions | Most rows repeat what the browser asks by itself at the right moment | Merge: app rules into OCADE Control, browser permissions into Settings, Privacy | Nothing |
| Home page, Invest | No use to a signed-in person in daily work. The owner asked for them | Hide in the profile menu, where both already are | They are seen less |
| Theme button in the top bar | Doubles Settings, Appearance; set once | Hide in the profile menu | One tap |
| Bell | Empty for almost everyone | Show it only when there is something to read | Nothing |
| Profile menu: Profile and Settings | Profile is a section of Settings | Merge: only Settings | Nothing |
| Profile menu: Take the tour | The first screen now explains itself | Hide in Help | Nothing |
| MADEE, Content (names) | A first-time person does not know what they are | Keep; name them for the job: Code, Video | The name MADEE in the menu |

## Chat

| Where | Why | Proposal | What is lost |
|---|---|---|---|
| Enhance (magic pen) | OCADE should understand a rough question without it | Remove; or hide in "+" | Seeing the improved prompt |
| Search the web switch | People do not know when an answer needs the web | Remove the switch; OCADE searches when needed | Forcing a search; `/search` can stay |
| Model picker | "OCADE" or "OCADE Pro" without a reason to choose | Hide in "+", with one line on what each is for | Nothing |
| Context ring (percent) | Technical; people do not know what a context window is | Remove; shorten long chats by itself | Watching the number |
| Good and Bad response | Nobody at OCADE receives them, although the app says thanks | Remove, or really send them after asking | Nothing today |
| Under an answer: 6 buttons | Only Copy is used often | Keep Copy and Try again; hide the rest in the menu | One tap |
| Menu of a message: Copy selected text | Selecting and copying already works everywhere | Remove | Nothing |
| Menu of a message: Branch from here, Continue generating | Rare | Hide: Continue only when an answer was cut off | Nothing |
| Commands `/plan`, `/goal`, `/compact`, `/tone` | Must be learned; plain words do the same | Remove from the list; keep `/image`, `/code`, `/search`, `/new` | Shortcuts of a few experts |
| Share, Export, Word, PDF and Markdown downloads | Five ways to take text out, in two menus | Merge into one Share menu | Markdown download can go |

## OCADE Control

| Where | Why | Proposal | What is lost |
|---|---|---|---|
| Ask first / Auto / Full access beside every task | Set once, not per task; "Full access" is a risky choice to show daily | Hide in Settings | Changing it in one tap |
| Speed card (time, steps, model calls) after a task | Interesting to us, not to the person | Hide behind "Details" | Nothing |
| Agents bar: names and dots of the agents | A person needs: working, how far, Stop | Remove names and dots | Seeing each agent |
| Settings: Work only in the background | Good, but should simply be how it works | Remove the switch, once it is the default everywhere | Letting it take the mouse by choice |
| Recipes: five stars and a share link on each row | 5 tap targets on each row for a private rating | Remove the stars; hide Share | Own ratings |
| Skills: address field "leave empty for a Windows app" | Puzzling before the first recording | Hide under "On a website" | Nothing |

## Settings

| Where | Why | Proposal | What is lost |
|---|---|---|---|
| General: Name chats automatically | Nobody wants chats called "New chat" | Remove; always on | Turning it off |
| General: Layout (Automatic, Phone, Computer) | The app fits itself to the screen | Remove | Forcing a layout |
| General: New chats open in | Doubles the switch in the message box | Remove; remember the last choice | Nothing |
| Appearance: Glass in 11 kinds | Decoration, and makes text harder to read | Remove, or keep one | Personal style |
| Appearance: accent colours and own colour | An own colour can make buttons unreadable | Keep the 5 colours, remove the free choice | Any other colour |
| Appearance: cursor colour, density | Too small to matter | Remove | Compact lists |
| Personalization, Custom instructions, Memory | Three places for "what OCADE knows about you" | Merge into About you | Nothing |
| Personalization: Warm and affectionate, Debate | Not for everyday problems | Remove | Two tones |
| Memory: on, online, offline, recent chats, account | Five switches for one question | Merge into one: Remember things about me | Fine control |
| Privacy: Send memory, Send instructions | The same switches a second time | Remove | Nothing |
| Security, Account, Profile | Delete account is shown three times, Email and Sign out twice | Merge into Account | Nothing |
| Usage, Subscription | Same subject | Merge into Plan and usage | Nothing |
| API keys | For developers only | Hide under Advanced | Nothing |
| Offline intelligence, Model storage | Same subject; engine and speed are technical | Merge into Offline chat | Technical details |
| Keyboard shortcuts | A list, not a setting | Hide in Help | Nothing |
| About: licences | Must stay, by law | Keep in Help | Nothing |

## Studios

| Where | Why | Proposal | What is lost |
|---|---|---|---|
| Business: Office, Audit data, PDF tools | Three tools a person must choose between before starting | Merge under the composer: give the file, say what you need | Nothing |
| Business: 12 templates | A prompt makes the same | Show 4, the rest under More | Nothing |
| Business: Audit "Download Markdown" | Word and PDF are what people use | Remove | Markdown |
| Study: Study guide and Summarise | Nearly the same result | Merge into Summarise | Nothing |
| Study: Research the web | The same as asking in the composer | Merge | Nothing |
| Content: Move left, Move right, Set start, Set end, Split | Hand editing before a video is even open | Hide until a video is open; then one Edit menu | Nothing |
| Image Studio: Simple shows 13 effects | More buttons than picture on a phone | Show Auto fix, Remove background, Crop; the rest under Effects | Nothing |
| Image Studio and MADEE: Pro on a phone | Desktop tools on a 390 px screen | Hide Pro on phones, reachable in the menu | Rare phone use |

## Keep, although they look like extras

Stop everything, Undo and Time machine, Sign out other devices, Temporary chat, Recently deleted, Download my data and Offline chat.
Each solves a problem that hurts when it happens.
