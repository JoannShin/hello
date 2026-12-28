// 단어 사전. 한 줄 = 대표 단어 | 비슷한 말 | AI가 내는 영어 이름 | 더 큰 묶음(여럿이면 쉼표)
// '# 이름' 줄 아래는 그 카테고리에 든다
// - AI 결과(영어)를 한국어 키워드로 바꿀 때
// - '개'로 찾아도 '강아지'가, '동물'로 찾아도 '강아지'가 나오게 할 때 쓴다.
const LINES = `
# 사물
교통수단|탈것,vehicle|vehicle conveyance|
자동차|차,차량,승용차,car,자가용,세단,suv,승합차,전기차|car automobile engine_vehicle suv jeep sportscar convertible limousine van|교통수단
레이싱|경주,racing|grand_prix formula_one_car nascar motorsport|자동차
트럭|truck|truck semi_truck firetruck|교통수단
버스|bus|bus|교통수단
택시·경찰차|경찰차,구급차|police_car ambulance|자동차
오토바이|바이크,motorcycle|motorcycle motocross scooter|교통수단
자전거|bicycle,bike|bicycle cycling|교통수단
기차|열차,지하철,train|train train_real train_station railroad monorail tramway track_rail|교통수단
비행기|항공기,airplane|airplane aircraft airport hangar|교통수단
헬리콥터|helicopter|helicopter|교통수단
드론|drone|drone_machine|
배|선박,보트,boat|boat watercraft sailboat yacht cruise_ship speedboat rowboat canoe kayak|교통수단
바퀴|타이어,wheel|wheel tire rim|
가구|furniture|furniture cabinet shed|
소파|sofa,couch|sofa|가구
의자|chair|chair chair_other armchair swivel_chair stool bench folding_chair seat|가구
식탁|테이블,탁자,table|table dining_room|가구
책상|desk|desk|가구
찬장|선반,수납장,shelf|bookshelf closet|가구
해먹|그물침대,hammock|hammock|
조명|전등,램프,light|lamp light light_bulb chandelier lantern spotlight|
촛불|양초,candle|candle candlestick|조명
거울|mirror|mirror|
러그·커튼|커튼,러그,카펫|curtain rug|집
전자제품|기기,기계,전자기기,electronics|consumer_electronics machine circuit_board|
청소기|진공청소기,무선청소기,청소,vacuum,청소기계,vacuum cleaner|vacuum|가전
휴대폰|핸드폰,스마트폰,폰,전화기,phone|phone|전자제품
컴퓨터|노트북,모니터,computer,laptop|computer laptop computer_monitor computer_keyboard computer_tower computer_mouse|전자제품
텔레비전|티비,tv|television|가전
카메라|camera|camera optical_equipment tripod|전자제품
세탁기|laundry,건조기,빨래,워시타워,washing machine|laundry_machine|가전
냉장고|fridge,김치냉장고,refrigerator|refrigerator|가전
헤드폰|이어폰,headphones|headphones|전자제품
스피커|speaker|speakers_music stereo|전자제품
시계|손목시계,watch,clock|clock watch timepiece stopwatch|
음식|요리,먹거리,food|food meat seafood casserole stir_fry curry condiment baked_goods|
라면|국수,면,noodle,ramen|ramen pasta spaghetti|음식
국물|찌개,soup|soup|음식
밥|쌀,rice|rice sushi risotto|음식
고기|스테이크,meat|steak beef fried_chicken grilled_chicken sausage bacon grill|음식
햄버거|burger|hamburger hotdog sandwich fries|음식
피자|pizza|pizza|음식
빵|베이커리,bread|bread white_bread bagel croissant pastry toaster|음식
디저트|케이크,과자,dessert|dessert cake cake_regular birthday_cake cupcake cookie ice_cream frozen_dessert chocolate candy doughnut donut pudding|음식
과일|fruit|fruit apple banana oranges citrus_fruit lemon grape strawberry berry cherry peach pear watermelon pineapple mango melon|음식
채소|야채,vegetable|vegetable salad tomato carrot broccoli lettuce onion potato pepper_veggie mushroom|음식
식재료|재료,ingredient||음식
음료|마실것,drink|drink juice smoothie soda milkshake straw_drinking tea_drink bubble_tea|
커피|coffee|coffee coffee_bean|음료
술|맥주,와인,alcohol|beer wine red_wine white_wine wine_bottle liquor cocktail martini sparkling_wine|음료
컵|잔,머그,cup|cup mug drinking_glass teapot|
병|bottle|bottle|
그릇|접시,식기,dish|bowl plate tableware utensil cookware cutting_board|
옷|의류,패션,clothing|clothing jacket suit gown hoodie jeans costume|
신발|운동화,구두,shoes|shoes footwear sneaker boot high_heel sandal|옷
모자|hat|hat headgear beanie cowboy_hat baseball_hat sunhat|옷
안경|선글라스,glasses|eyeglasses sunglasses goggles|옷
가방|bag|bag backpack purse luggage suitcase|
장신구|주얼리,보석,jewelry|jewelry tiara|
화장품|뷰티,cosmetics|cosmetic_tool|
우산|umbrella|umbrella|
책|book|book magazine newspaper|
글자|문서,자막,text|document printed_page handwriting screenshot|
장난감|인형,toy|toy doll stuffed_animals train_toy vehicle_toy blocks|
선물|gift|gift|
풍선|balloon|balloon balloon_hotair|
가전|가전제품,생활가전,주방가전,home appliance|appliance|전자제품
로봇청소기|로보락,robot vacuum||청소기
블렌더|믹서기,믹서,주서기,착즙기,blender,mixer|blender juicer|가전
커피머신|커피메이커,에스프레소머신,캡슐커피,coffee machine||가전
오븐·전자레인지|오븐,전자레인지,인덕션,가스레인지,에어프라이어,oven,microwave|oven toaster_oven microwave stove|가전
식기세척기|dishwasher|dishwasher|가전
에어컨|냉방기,air conditioner||가전
선풍기|서큘레이터,fan|electric_fan|가전
공기청정기|가습기,제습기,air purifier||가전
다리미|스타일러,의류관리기,iron|iron_clothing|가전
정수기|water purifier||가전
태블릿|아이패드,tablet,ipad||전자제품
게임기|게임,콘솔,조이스틱,game|gamepad videogame games joystick|전자제품
로봇|robot||전자제품
로켓·우주선|로켓,우주선,rocket|rocket|교통수단
중장비|굴착기,불도저,포클레인|backhoe bulldozer forklift tractor|교통수단
유모차|stroller|stroller|
주전자·냄비|주전자,냄비,프라이팬,kettle,pan|kettle pan pot_cooking wok|
칼|나이프,knife|knife sword dagger|
도구|공구,연장,tool|tool hammer wrench screwdriver drill toolbox|
향수|퍼퓸,fragrance,perfume||화장품
넥타이·정장|넥타이,턱시도,tuxedo|necktie bowtie tuxedo|옷
트로피·메달|트로피,메달,trophy|trophy medal|
돈|지폐,현금,동전,money|money currency coin|
공|ball|ball|
# 인물
사람|인물,인간,people,person|people crowd|
여성|여자,여인,숙녀,woman,women,female||사람
남성|남자,신사,man,men,male||사람
아이|어린이,꼬마,키즈,child,kid,유아|child|사람
아기|갓난아기,영아,베이비,baby,infant|baby|아이
여자아이|소녀,여아,여자애,딸,girl||아이,여성
남자아이|소년,남아,남자애,아들,boy||아이,남성
청소년|십대,10대,학생,틴에이저,teen,teenager|teen|사람
어른|성인,adult|adult|사람
청년|젊은이,젊은사람,20대,30대,young||어른
중년|아저씨,아주머니,아줌마,40대,50대,middle-aged||어른
노인|할머니,할아버지,어르신,시니어,노년,60대,70대,senior,elderly||어른
외국인|해외모델,외국모델,foreigner||사람
아티스트|가수,배우,연예인,아이돌,모델,셀럽,celebrity||사람
신부·신랑|신부,신랑|bride groom bridesmaid|사람
# 인물 그룹
한 사람|혼자,1인,솔로,alone||사람
두 사람|둘이,2인,둘이서,two people||사람
여러 사람|단체,그룹,무리,여럿,group||사람
가족|식구,패밀리,부모,엄마,아빠,부모님,family||사람
연인|애인,커플,남자친구,여자친구,데이트,couple,lover||사람
부부|신혼부부,남편,아내,married||연인,가족
친구|우정,벗,친구들,friend,friends||사람
형제자매|형제,자매,남매,쌍둥이,siblings||가족
동료|직장인,회사원,팀,coworker,team||사람
군중|인파,crowd,관중,많은사람|crowd|사람
# 생물
동물|짐승,animal|animal mammal ungulates marsupial rodent zoo|
반려동물|애완동물,펫,pet||동물
강아지|개,반려견,멍멍이,dog,puppy,애견,애완견,댕댕이|dog canine hound collie corgi poodle beagle bulldog pug retriever terrier spaniel husky sheepdog german_shepherd chihuahua dachshund dalmatian doberman greyhound malamute mastiff pitbull pomeranian rottweiler schnauzer bichon jack_russell_terrier australian_shepherd bernese_mountain saint_bernard|반려동물
고양이|냥이,반려묘,cat,kitten|cat adult_cat feline kitten|반려동물
새|조류,bird|bird sparrow pigeon parrot parakeet eagle owl gull swan dove raven raptor hummingbird cockatoo toucan pelican heron stork flamingo peacock woodpecker sandpiper vulture ostrich|동물
닭·오리|닭,오리,가금류|poultry|동물
말|승마,horse|horse equestrian jockey_horse dressage donkey zebra|동물
소|젖소,cow|cow bison|동물
양|sheep|sheep goat llama|동물
돼지|pig|pig boar|동물
사슴|deer|deer elk moose|동물
토끼|rabbit|rabbit|동물
곰|bear|bear panda koala|동물
맹수|사자,호랑이|lion tiger leopard cheetah lynx bobcat cougar|동물
코끼리|elephant|elephant|동물
여우·늑대|여우,늑대|fox coyote_wolf hyena|동물
원숭이|침팬지,고릴라,monkey|lemur|동물
파충류|reptile|reptile monitor_lizard|동물
뱀|구렁이,snake|snake snake_other rattlesnake python|파충류
거북이|turtle|turtle tortoise|파충류
악어|crocodile|alligator_crocodile|파충류
도마뱀|이구아나,카멜레온,lizard|lizard iguana gecko chameleon|파충류
개구리|frog|frog toad|동물
다람쥐·햄스터|다람쥐,햄스터,쥐|squirrel hamster rat gerbil chinchilla guinea_pig|동물
기린·하마·코뿔소|기린,하마,코뿔소|giraffe hippopotamus rhinoceros|동물
캥거루|kangaroo|kangaroo|동물
낙타|camel|camel|동물
물고기|생선,fish|fish koi goldfish clownfish angelfish aquarium fishtank fishbowl|동물
고래|돌고래|whale dolphin cetacean|동물
상어|shark|shark|동물
펭귄|penguin|penguin|동물
물개|바다표범,seal|seal sealion walrus otter|동물
해파리·문어|해파리,문어,오징어|jellyfish cephalopod|동물
공룡|dinosaur|dinosaur|동물
거미|spider|spider arachnid scorpion|곤충
곤충|벌레,insect|insect bee ant beetle dragonfly ladybug moth caterpillar arthropods|동물
나비|butterfly|butterfly|곤충
식물|풀,잎,초록,plant|plant vegetation foliage shrub ferns grass moss ivy decorative_plant|자연
나무|tree|tree branch palm_tree oak_tree maple_tree evergreen willow sequoia eucalyptus_tree|자연
나뭇잎|잎사귀,이파리,leaf||식물
꽃|flower|flower blossom flower_arrangement bouquet rose tulip sunflower lily daisy daffodil orchid hydrangea marigold dahlia carnation chrysanthemum lavender petunia|식물
선인장|cactus|cactus|식물
# 카메라
클로즈업|얼굴,접사,closeup,클로즈샷,타이트샷,익스트림클로즈업,close-up,매크로||
전신샷|풀샷,풀숏,전신,full shot||
와이드샷|원경,롱샷,익스트림롱샷,와이드,wide shot||
바스트샷|상반신,미디엄샷,bust shot||
탑샷|부감,버즈아이,버드아이,항공샷,직부감,topshot,탑뷰,톱뷰,위에서본,부감샷,top view,overhead,버드아이뷰||
항공샷|드론샷,aerial,항공촬영,드론뷰,에어리얼||
로우앵글|아래에서본,앙각,low angle||
하이앵글|high angle||
팔로업|팔로우샷,따라가는,트래킹샷,추적샷,follow,follow-up,tracking||
원테이크|롱테이크,한번에찍은,one take,long take||
고속 카메라|고속카메라,고속촬영,슬로모션,슬로우모션,슬로우,초고속,slow motion,high speed||
핸드헬드|흔들리는,손으로든,handheld||
줌|줌인,줌아웃,zoom||
패닝|팬,틸트,pan||
회전샷|360도,아크샷,오빗,orbit||
아웃포커싱|아웃포커스,보케,심도,배경흐림,bokeh||
분할화면|화면분할,split screen||
후면샷|뒷모습,백샷||
시점샷|pov,1인칭,일인칭||
타임랩스|timelapse,하이퍼랩스,저속촬영||
# 배경
자연|야외,nature|outdoor land|
숲|수풀,forest|forest jungle|자연
바다|해양,ocean,sea,오션,파도|ocean|물
해변|바닷가,해안,beach|beach shore sand sandcastle|자연
물|수면,water|water water_body liquid waterways wetland|자연
물보라|물방울,물튀김,splash||물
강|river|river creek|물
호수|lake|lake|물
폭포|waterfall|waterfall|물
수중|물속,underwater|underwater scuba snorkeling coral_reef|물
산|mountain|mountain hill|자연
절벽|cliff|cliff|자연
협곡|canyon|canyon|자연
바위|돌,rock|rocks|자연
사막|desert|desert sand_dune|자연
섬|island|island|자연
동굴|cave|cave|자연
설원|눈,겨울,snow|snow glacier iceberg snowman snowball frozen ice|자연
화산|volcano|volcano lava|자연
들판|논,밭,초원,field|agriculture farm rice_field vineyard orchard wheat|자연
하늘|sky|sky blue_sky|자연
구름|cloud|cloudy|하늘
안개|연무,fog|haze|자연
노을|석양,일몰,일출,sunset,sunrise|sunset_sunrise|하늘
밤하늘|별,star|night_sky aurora|하늘,밤
달|moon|moon|하늘
태양|해,햇빛,햇살,sun|sun sunbathing|하늘
무지개|rainbow|rainbow|하늘
번개|천둥,lightning|lightning thunderstorm|날씨
비|비오는,우천,rain||날씨
날씨|weather|storm blizzard tornado|
불|불꽃,화염,fire|fire flame embers fireplace|
연기|smoke|smokestack|
도시|시내,city|cityscape skyscraper|
건물|빌딩,건축,building,건축물,고층빌딩|building apartment tower dome castle belltower clock_tower|도시
거리|길거리,street|street sidewalk streetcar crosswalk|도시
골목|alley|alley|거리
가로등|lamppost|lamppost|거리
간판|sign|sign street_sign storefront billboards|도시
네온|네온사인,neon||
옥상|지붕,rooftop|roof|건물
다리|교량,bridge|bridge|도시
도로|길,road|road road_other dirt_road trail path driveway|
주차장|parking|parking_lot garage|도시
터널|tunnel|tunnel|도로
계단|stairs|stairs escalator|건물
등대|lighthouse|lighthouse|건물
유적|ruins|ruins monument statue megalith pyramid obelisk|건물
항구|harbor|harbour pier dock shipyard|바다
공원|park|park playground garden|
놀이공원|amusement park|amusement_park carousel ferris_wheel rollercoaster fairground|
실내|내부,indoor|interior_room|
집|가정,주택,home,house|house_single domicile|
거실|living room,응접실|living_room|집
주방|부엌,kitchen|kitchen kitchen_room kitchen_countertop kitchen_oven kitchen_faucet kitchen_sink|집
침실|침대,bedroom|bedroom bed bedding pillow|집
욕실|화장실,bathroom|bathroom bathroom_room bathroom_faucet bath shower washbasin toilet_seat|집
테라스|발코니,베란다,terrace|patio balcony porch deck pergola|집
창가|창문,유리창,window|window|
문|door|door|
사무실|오피스,office|cubicle office_supplies conference|
가게|상점,매장,shop|interior_shop shopping_cart|
식당|레스토랑,restaurant|restaurant bar|가게
카페|커피숍,cafe||가게
창고|warehouse|barn|
스튜디오|studio||
학교|교실,classroom|classroom chalkboard whiteboard graduation|
도서관|library|library|
병원|의료,hospital|hospital medicine stethoscope lab_coat|
박물관|미술관,museum|museum|
무대|stage||
수영장|풀장,pool|pool|물
비 오는 밤|||비
모래먼지|먼지,흙먼지||
밤|야간,한밤,심야,밤거리,night||
우주|행성,은하,space|celestial_body celestial_body_other|
기하학|기하학적인,도형,패턴,무늬,geometric,pattern|polka_dots|
구조물|철골,구조,조형물,structure|dam crane_construction wind_turbine windmill pylon|
단색 배경|단색배경,흰배경,호리존,무지배경,plain background||
온실|greenhouse|greenhouse|
공사장|건설현장,construction||구조물
공장|산업현장,factory||건물
교회·성당|교회,성당,church||건물
한옥|기와집,궁궐,고궁,전통가옥||건물
경기장|스타디움,stadium|stadium arena bleachers|건물
# 그 밖
불꽃놀이|폭죽,fireworks|fireworks firecracker pyrotechnics sparkler|
주행|질주,운전,드라이브,driving||
질주|||주행
크리스마스|성탄절,christmas|christmas_tree christmas_decoration santa_claus|
결혼식|웨딩,wedding|wedding wedding_dress wedding_cake|
축하|파티,celebration|celebration carnival parade|
공연|콘서트,무대,concert|concert performance entertainer singer theater nightclub|
춤|댄스,dance|dancing ballet ballet_dancer breakdancing|
음악|악기,연주,music|music musical_instrument guitar piano drum violin trumpet saxophone orchestra microphone|
미술|그림,예술,art|art painting graffiti origami|
운동|스포츠,sport|sport sports_equipment athletics recreation|
헬스|피트니스,gym|health_club workout treadmill dumbbell barbell|운동
요가|yoga|yoga|운동
축구|soccer|soccer|운동
야구|baseball|baseball baseball_bat|운동
농구|basketball|basketball|운동
골프|golf|golf golf_course golf_ball golf_club|운동
테니스|tennis|tennis badminton|운동
수영|swim|swimming swimsuit|운동
서핑|surf|surfing surfboard windsurfing kiteboarding|운동
스키|스노보드,ski|skiing snowboarding ski_equipment chairlift snowboard|운동
스케이트보드|skateboard|skateboarding skateboard skatepark|운동
등산|하이킹,캠핑,hiking|hiking camping tent rock_climbing|운동
SF|에스에프,공상과학,sci-fi,미래,사이파이,사이버펑크||
휴식|쉬는,쉼,relax||
코믹|웃긴,유머,개그,재미있는,코미디,funny||
그래픽|모션그래픽,CG,컴퓨터그래픽,3D,graphic,motion graphics|diagram chart|
일러스트|삽화,드로잉,손그림,illustration|illustrations|그래픽
카툰|카툰스타일,만화,애니메이션,애니,cartoon,anime,animation||그래픽
초월적인|신비로운,신비한,몽환적인,환상적인,판타지,초현실적인,초현실,surreal,dreamy||
영화같은|영화,시네마틱,필름룩,영화적인,cinematic,film||
웅장한|웅장,장엄한,거대한,압도적인,스케일,epic,grand||
고급스러운|럭셔리,우아한,세련된,luxury,elegant||
감성적인|감성,감동적인,뭉클한,emotional||
역동적인|다이내믹,박진감,빠른,에너지,dynamic||
귀여운|사랑스러운,cute||
미니멀|미니멀한,심플한,단순한,minimal||
레트로|복고,빈티지,옛날,retro,vintage||
나레이션|내레이션,해설,성우,보이스오버,narration,voiceover||
대사|대화,말소리,이야기하는,dialogue||
노래|가창,CM송,씨엠송,징글,singing,song||음악
웃음|웃는,미소,laugh,smile||
환호|박수,응원,cheer||
달리기|뛰는,런닝,러닝,조깅,running||운동
추격|쫓는,쫓기는,도망,chase||역동적인
요리하는|조리,쿠킹,cooking||
어두움|어두운,다크,dark||
밝음|밝은,화사한,환한,bright||
따뜻함|따뜻한,포근한,warm||
차가움|차가운,시원한,cool,cold||
차분함|차분한,잔잔한,고요한,calm||
무채색|흑백,모노톤,black and white,monochrome||
`;

const norm = (s) => String(s).toLowerCase().trim().replace(/\s+/g, ' ');

const concepts = new Map(); // 대표 단어 → {name, parent}
const wordTo = new Map(); // 단어 → 대표 단어 집합
const labelTo = new Map(); // 영어 이름 → 대표 단어

const CATEGORIES = [];
for (const line of LINES.trim().split('\n')) {
  if (line.startsWith('# ')) { CATEGORIES.push(line.slice(2)); continue; }
  const [name, syn, labels, parent] = line.split('|');
  concepts.set(name, { name, parents: parent ? parent.split(',') : [], category: CATEGORIES.at(-1) });
  for (const w of [name, ...syn.split(',')].filter(Boolean)) {
    const k = norm(w);
    if (!wordTo.has(k)) wordTo.set(k, new Set());
    wordTo.get(k).add(name);
  }
  for (const l of labels.split(' ').filter(Boolean)) if (!labelTo.has(l)) labelTo.set(l, name);
}

function ancestors(name) {
  const out = [], look = [...(concepts.get(name)?.parents || [])];
  for (let p; (p = look.shift());) if (!out.includes(p)) { out.push(p); look.push(...(concepts.get(p)?.parents || [])); }
  return out;
}

/** 단어가 뜻하는 대표 단어들 */
const conceptsOf = (word) => { const k = norm(word); return [...(wordTo.get(k) || wordTo.get(k.replaceAll(' ', '')) || [])]; };
/** 키워드가 드는 카테고리. 사전에 없는 말은 '그 밖' */
const categoryOf = (word) => concepts.get(word)?.category || concepts.get(conceptsOf(word)[0])?.category || '그 밖';
/** 키워드를 카테고리로 나눈다: [['사물', ['소파', …]], …]. 빈 카테고리는 뺀다 */
const grouped = (tags) => CATEGORIES.map((c) => [c, tags.filter((t) => categoryOf(t) === c)]).filter(([, l]) => l.length);

const BROAD = new Set(['가전', '어른', '파충류', '그래픽', '구조물', '자연', '사람', '동물', '교통수단', '전자제품', '음식', '가구', '실내', '물', '식물', '도시', '운동', '반려동물', '하늘', '건물', '음료', '옷']);

/** AI가 본 결과 한 장면 → 한국어 키워드, 분위기 */
function describe(scene) {
  const score = new Map();
  for (const [label, conf] of Object.entries(scene.labels || {})) {
    const ko = labelTo.get(label);
    if (ko && conf > (score.get(ko) || 0)) score.set(ko, conf);
  }
  if (scene.people > 0) score.set('사람', Math.max(0.9, score.get('사람') || 0));
  if (scene.face > 0.35) score.set('클로즈업', 0.7);
  // 구체적인 단어를 앞에 둔다: '강아지'가 있으면 '동물'은 검색용 묶음이 대신한다
  const covered = new Set([...score.keys()].flatMap(ancestors));
  const tags = [...score]
    .filter(([k]) => !covered.has(k))
    .sort((a, b) => b[1] - (BROAD.has(b[0]) ? 0.5 : 0) - (a[1] - (BROAD.has(a[0]) ? 0.5 : 0)))
    .slice(0, 8)
    .map(([k]) => k);
  // 몇 사람인지와 소리는 따로 센다
  const n = scene.people || 0, hear = scene.sounds || {}, more = [n >= 8 ? '군중' : n >= 3 ? '여러 사람' : n === 2 ? '두 사람' : n === 1 ? '한 사람' : null,
    hear.speech > 0.6 && (n ? '대사' : '나레이션'), hear.singing > 0.6 && '노래', hear.laughter > 0.6 && '웃음', Math.max(hear.cheering || 0, hear.applause || 0) > 0.6 && '환호', hear.rain > 0.7 && '비', ...(scene.shot || [])];
  return { tags: [...new Set([...tags, ...more.filter(Boolean)])], mood: moodOf(scene) };
}

function moodOf({ lum = 0.5, sat = 0.2, warm = 0 }) {
  if (lum < 0.22) return '어두움';
  if (sat < 0.05) return '무채색';
  if (warm > 0.12) return '따뜻함';
  if (warm < -0.12) return '차가움';
  if (lum > 0.65) return '밝음';
  return '차분함';
}

export { CATEGORIES, categoryOf, grouped, norm, conceptsOf, ancestors, describe, labelTo, concepts };
