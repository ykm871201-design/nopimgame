// 기본 낱말 데이터 (국어 3-2 나, 4단원 '서로 존중하며 대화해요' 210쪽 높임의 뜻이 있는 낱말 기억 놀이)
// difficulty: 1 = 기본(자주 쓰는 명사·동사), 2 = 보통, 3 = 어려움(뜻 연결이 덜 익숙한 낱말)

export interface WordPair {
  id: string;
  plain: string; // 본래의 낱말
  honorific: string; // 높임의 뜻이 있는 낱말
  example: string; // 바르게 쓰는 예문
  difficulty: 1 | 2 | 3;
  base?: string; // 기본형 놀이에서 고른 두 활용형(plain, honorific)의 기본형
}

export const DEFAULT_WORDS: WordPair[] = [
  { id: 'w01', plain: '밥', honorific: '진지', example: '할머니께서 진지를 잡수세요.', difficulty: 1 },
  { id: 'w02', plain: '생일', honorific: '생신', example: '할아버지의 생신을 축하드려요.', difficulty: 1 },
  { id: 'w03', plain: '나이', honorific: '연세', example: '할머니, 연세가 어떻게 되세요?', difficulty: 1 },
  { id: 'w04', plain: '이름', honorific: '성함', example: '할아버지께 성함을 여쭈어보았어요.', difficulty: 1 },
  { id: 'w05', plain: '말', honorific: '말씀', example: '선생님 말씀을 귀 기울여 들어요.', difficulty: 1 },
  { id: 'w06', plain: '집', honorific: '댁', example: '주말에 할머니 댁에 놀러 갔어요.', difficulty: 1 },
  { id: 'w07', plain: '사람', honorific: '분', example: '저기 계신 분이 우리 할머니세요.', difficulty: 2 },
  { id: 'w08', plain: '먹다', honorific: '잡수시다', example: '할아버지께서 저녁을 맛있게 잡수셨어요.', difficulty: 2 },
  { id: 'w09', plain: '자다', honorific: '주무시다', example: '할머니께서 방에서 주무세요.', difficulty: 1 },
  { id: 'w10', plain: '있다', honorific: '계시다', example: '아버지께서 거실에 계세요.', difficulty: 2 },
  { id: 'w11', plain: '아프다', honorific: '편찮으시다', example: '할머니께서 편찮으셔서 병원에 가셨어요.', difficulty: 2 },
  { id: 'w12', plain: '죽다', honorific: '돌아가시다', example: '증조할아버지께서는 오래전에 돌아가셨어요.', difficulty: 3 },
  { id: 'w13', plain: '주다', honorific: '드리다', example: '할머니께 선물을 드렸어요.', difficulty: 2 },
  { id: 'w14', plain: '묻다', honorific: '여쭙다', example: '선생님께 궁금한 것을 여쭈어보았어요.', difficulty: 3 },
  { id: 'w15', plain: '데리다', honorific: '모시다', example: '할아버지를 모시고 병원에 갔어요.', difficulty: 3 },
  { id: 'w16', plain: '보다', honorific: '뵙다', example: '주말에 할머니를 뵈러 가요.', difficulty: 3 },
];

export const DIFFICULTY_LABEL: Record<1 | 2 | 3, string> = { 1: '기본', 2: '보통', 3: '어려움' };
