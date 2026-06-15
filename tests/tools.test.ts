import { jest } from '@jest/globals';

// Mock logger and insights
jest.unstable_mockModule('../src/utils/logger.js', () => ({
  logger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn()
  }
}));

jest.unstable_mockModule('../src/utils/appInsights.js', () => ({
  insights: {
    trackEvent: jest.fn(),
    trackDependency: jest.fn(),
    trackException: jest.fn()
  }
}));

// Create mock client methods
const mockGetMyBoards = jest.fn();
const mockGetCard = jest.fn();
const mockGetListCards = jest.fn();
const mockGetBoardLists = jest.fn();
const mockUpdateCard = jest.fn();
const mockGetBoard = jest.fn();
const mockGetBoardCards = jest.fn();
const mockCreateList = jest.fn();

const mockGetCardAttachments = jest.fn();
const mockDownloadAttachment = jest.fn();

jest.unstable_mockModule('../src/trello/client.js', () => ({
  TrelloClient: jest.fn().mockImplementation(() => ({
    getMyBoards: mockGetMyBoards,
    getCard: mockGetCard,
    getListCards: mockGetListCards,
    getBoardLists: mockGetBoardLists,
    updateCard: mockUpdateCard,
    getBoard: mockGetBoard,
    getBoardCards: mockGetBoardCards,
    createCard: jest.fn(),
    moveCard: jest.fn(),
    deleteCard: jest.fn(),
    search: jest.fn(),
    addCommentToCard: jest.fn(),
    createList: mockCreateList,
    getCardAttachments: mockGetCardAttachments,
    downloadAttachment: mockDownloadAttachment
  }))
}));

// Dynamically import after mocks
const { handleListBoards } = await import('../src/tools/boards.js');
const { handleGetCard, handleArchiveCard, handleGetCardByNumber } = await import('../src/tools/cards.js');
const { handleTrelloGetListCards, handleTrelloCreateList } = await import('../src/tools/lists.js');
const { handleTrelloFilterLists } = await import('../src/tools/boards.js');

describe('handleListBoards', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.TRELLO_API_KEY = 'test-key';
    process.env.TRELLO_TOKEN = 'test-token';
  });

  it('should return a list of boards', async () => {
    mockGetMyBoards.mockResolvedValueOnce({
      data: [
        {
          id: 'board1',
          name: 'My Board',
          desc: 'A test board',
          shortUrl: 'https://trello.com/b/board1',
          dateLastActivity: '2025-01-01T00:00:00Z',
          closed: false
        }
      ],
      rateLimit: { limit: 300, remaining: 299, resetTime: 10 }
    });

    const result = await handleListBoards({});

    expect(result.content[0].type).toBe('text');
    const parsed = JSON.parse(result.content[0].text);
    expect(parsed.summary).toContain('1');
    expect(parsed.boards).toHaveLength(1);
    expect(parsed.boards[0].name).toBe('My Board');
  });

  it('should handle empty board list', async () => {
    mockGetMyBoards.mockResolvedValueOnce({
      data: [],
      rateLimit: undefined
    });

    const result = await handleListBoards({});
    const parsed = JSON.parse(result.content[0].text);
    expect(parsed.boards).toHaveLength(0);
    expect(parsed.summary).toContain('0');
  });

  it('should return error when credentials are missing', async () => {
    delete process.env.TRELLO_API_KEY;
    delete process.env.TRELLO_TOKEN;

    const result = await handleListBoards({});
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('Error');
  });
});

describe('handleGetCard', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.TRELLO_API_KEY = 'test-key';
    process.env.TRELLO_TOKEN = 'test-token';
  });

  it('should return card details', async () => {
    mockGetCard.mockResolvedValueOnce({
      data: {
        id: 'card1',
        idShort: 168,
        name: 'Test Card',
        desc: 'Card description',
        shortUrl: 'https://trello.com/c/card1',
        idList: 'list1',
        idBoard: 'board1',
        pos: 1,
        due: null,
        dueComplete: false,
        closed: false,
        dateLastActivity: '2025-01-01T00:00:00Z',
        labels: [],
        members: [],
        checklists: []
      },
      rateLimit: undefined
    });

    const result = await handleGetCard({ cardId: 'card1' });

    const parsed = JSON.parse(result.content[0].text);
    expect(parsed.card.id).toBe('card1');
    expect(parsed.card.idShort).toBe(168);
    expect(parsed.card.name).toBe('Test Card');
    expect(parsed.summary).toContain('Test Card');
  });

  it('should return error for missing cardId', async () => {
    const result = await handleGetCard({});
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('Error');
  });

  it('should handle API errors gracefully', async () => {
    mockGetCard.mockRejectedValueOnce(new Error('Network failure'));

    const result = await handleGetCard({ cardId: 'card1' });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('Network failure');
  });

  describe('image download behavior', () => {
    const cardData = {
      id: 'card1',
      name: 'Test Card',
      desc: '',
      shortUrl: 'https://trello.com/c/card1',
      idList: 'list1',
      idBoard: 'board1',
      pos: 1,
      due: null,
      dueComplete: false,
      closed: false,
      dateLastActivity: '2025-01-01T00:00:00Z',
      labels: [],
      members: [],
      checklists: []
    };

    afterEach(() => {
      delete process.env.TRELLO_DOWNLOAD_IMAGES;
    });

    it('should skip the attachments call when TRELLO_DOWNLOAD_IMAGES=false', async () => {
      process.env.TRELLO_DOWNLOAD_IMAGES = 'false';
      mockGetCard.mockResolvedValueOnce({ data: cardData, rateLimit: undefined });

      const result = await handleGetCard({ cardId: 'card1' });

      expect(mockGetCardAttachments).not.toHaveBeenCalled();
      expect(mockDownloadAttachment).not.toHaveBeenCalled();
      const parsed = JSON.parse(result.content[0].text);
      expect(parsed.card.attachments).toBeUndefined();
      expect(parsed.card.imageDownloads).toBeUndefined();
      expect(result.content).toHaveLength(1);
    });

    it('should download eligible image attachments and append image content blocks', async () => {
      mockGetCard.mockResolvedValueOnce({ data: cardData, rateLimit: undefined });
      mockGetCardAttachments.mockResolvedValueOnce({
        data: [
          { id: 'a1', name: 'photo.png', url: 'https://trello-attachments.s3.amazonaws.com/x/photo.png', mimeType: 'image/png', bytes: 1024 }
        ],
        rateLimit: undefined
      });
      mockDownloadAttachment.mockResolvedValueOnce({ data: 'aGVsbG8=', mimeType: 'image/png' });

      const result = await handleGetCard({ cardId: 'card1' });

      expect(mockDownloadAttachment).toHaveBeenCalledWith('https://trello-attachments.s3.amazonaws.com/x/photo.png');
      expect(result.content).toHaveLength(2);
      expect(result.content[1]).toEqual({ type: 'image', data: 'aGVsbG8=', mimeType: 'image/png' });
      const parsed = JSON.parse(result.content[0].text);
      expect(parsed.card.attachments[0].isImage).toBe(true);
      expect(parsed.card.imageDownloads[0]).toContain('downloaded');
    });

    it('should not download images from disallowed hosts', async () => {
      mockGetCard.mockResolvedValueOnce({ data: cardData, rateLimit: undefined });
      mockGetCardAttachments.mockResolvedValueOnce({
        data: [
          { id: 'a1', name: 'evil.png', url: 'http://169.254.169.254/latest/meta-data/', mimeType: 'image/png', bytes: 1024 }
        ],
        rateLimit: undefined
      });

      const result = await handleGetCard({ cardId: 'card1' });

      expect(mockDownloadAttachment).not.toHaveBeenCalled();
      expect(result.content).toHaveLength(1);
      const parsed = JSON.parse(result.content[0].text);
      expect(parsed.card.imageDownloads[0]).toContain('skipped');
      expect(parsed.card.imageDownloads[0]).toContain('allowlist');
    });

    it('should skip oversized images', async () => {
      mockGetCard.mockResolvedValueOnce({ data: cardData, rateLimit: undefined });
      mockGetCardAttachments.mockResolvedValueOnce({
        data: [
          { id: 'a1', name: 'huge.png', url: 'https://trello-attachments.s3.amazonaws.com/x/huge.png', mimeType: 'image/png', bytes: 10 * 1024 * 1024 }
        ],
        rateLimit: undefined
      });

      const result = await handleGetCard({ cardId: 'card1' });

      expect(mockDownloadAttachment).not.toHaveBeenCalled();
      const parsed = JSON.parse(result.content[0].text);
      expect(parsed.card.imageDownloads[0]).toContain('skipped');
      expect(parsed.card.imageDownloads[0]).toContain('bytes');
    });

    it('should ignore non-image attachments', async () => {
      mockGetCard.mockResolvedValueOnce({ data: cardData, rateLimit: undefined });
      mockGetCardAttachments.mockResolvedValueOnce({
        data: [
          { id: 'a1', name: 'doc.pdf', url: 'https://trello-attachments.s3.amazonaws.com/x/doc.pdf', mimeType: 'application/pdf', bytes: 1024 }
        ],
        rateLimit: undefined
      });

      const result = await handleGetCard({ cardId: 'card1' });

      expect(mockDownloadAttachment).not.toHaveBeenCalled();
      expect(result.content).toHaveLength(1);
      const parsed = JSON.parse(result.content[0].text);
      expect(parsed.card.attachments[0].isImage).toBe(false);
      expect(parsed.card.imageDownloads).toEqual([]);
    });
  });
});

describe('handleGetCardByNumber', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.TRELLO_API_KEY = 'test-key';
    process.env.TRELLO_TOKEN = 'test-token';
  });

  const boardCards = [
    {
      id: 'cardA',
      idShort: 167,
      name: 'Earlier card',
      shortUrl: 'https://trello.com/c/cardA',
      idList: 'list1',
      idBoard: 'board1',
      closed: false
    },
    {
      id: 'cardB',
      idShort: 168,
      name: 'The card we want',
      shortUrl: 'https://trello.com/c/cardB',
      idList: 'list2',
      idBoard: 'board1',
      closed: false
    }
  ];

  it('resolves a card by its board-local number (idShort)', async () => {
    mockGetBoardCards.mockResolvedValueOnce({ data: boardCards, rateLimit: undefined });

    const result = await handleGetCardByNumber({ boardId: 'board1', cardNumber: 168 });
    const parsed = JSON.parse(result.content[0].text);

    expect(mockGetBoardCards).toHaveBeenCalledWith('board1', { filter: 'all' });
    expect(parsed.card.id).toBe('cardB');
    expect(parsed.card.idShort).toBe(168);
    expect(parsed.card.name).toBe('The card we want');
  });

  it('returns an error when no card has that number', async () => {
    mockGetBoardCards.mockResolvedValueOnce({ data: boardCards, rateLimit: undefined });

    const result = await handleGetCardByNumber({ boardId: 'board1', cardNumber: 999 });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('999');
  });

  it('returns an error when cardNumber is missing', async () => {
    const result = await handleGetCardByNumber({ boardId: 'board1' });
    expect(result.isError).toBe(true);
  });
});

describe('handleTrelloGetListCards', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.TRELLO_API_KEY = 'test-key';
    process.env.TRELLO_TOKEN = 'test-token';
  });

  const sampleCards = [
    {
      id: 'card1',
      idShort: 11,
      name: 'Card One',
      desc: 'Description one',
      shortUrl: 'https://trello.com/c/card1',
      idList: 'list1',
      idBoard: 'board1',
      pos: 1,
      due: '2025-06-01T00:00:00Z',
      dueComplete: false,
      closed: false,
      dateLastActivity: '2025-01-01T00:00:00Z',
      labels: [{ id: 'label1', name: 'Bug', color: 'red' }],
      members: [{ id: 'mem1', fullName: 'John', username: 'john' }]
    },
    {
      id: 'card2',
      idShort: 12,
      name: 'Card Two',
      desc: '',
      shortUrl: 'https://trello.com/c/card2',
      idList: 'list1',
      idBoard: 'board1',
      pos: 2,
      due: null,
      dueComplete: false,
      closed: false,
      dateLastActivity: '2025-01-02T00:00:00Z',
      labels: [],
      members: []
    }
  ];

  it('should return compact card list by default (compact=true)', async () => {
    mockGetListCards.mockResolvedValueOnce({
      data: sampleCards,
      rateLimit: undefined
    });

    const result = await handleTrelloGetListCards({ listId: 'list1' });
    const parsed = JSON.parse(result.content[0].text);

    expect(parsed.cards).toHaveLength(2);
    // Compact mode: id, idShort, name, url, listId
    expect(parsed.cards[0]).toEqual({
      id: 'card1',
      idShort: 11,
      name: 'Card One',
      url: 'https://trello.com/c/card1',
      listId: 'list1'
    });
    // Should NOT have description, labels, members, etc.
    expect(parsed.cards[0].description).toBeUndefined();
    expect(parsed.cards[0].labels).toBeUndefined();
  });

  it('should return full card details when compact=false', async () => {
    mockGetListCards.mockResolvedValueOnce({
      data: sampleCards,
      rateLimit: undefined
    });

    const result = await handleTrelloGetListCards({ listId: 'list1', compact: false });
    const parsed = JSON.parse(result.content[0].text);

    expect(parsed.cards).toHaveLength(2);
    // Full mode should include description, labels, members
    expect(parsed.cards[0].description).toBe('Description one');
    expect(parsed.cards[0].labels).toHaveLength(1);
    expect(parsed.cards[0].labels[0].name).toBe('Bug');
    expect(parsed.cards[0].members).toHaveLength(1);
    expect(parsed.cards[1].description).toBe('No description');
  });
});

describe('handleTrelloFilterLists', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.TRELLO_API_KEY = 'test-key';
    process.env.TRELLO_TOKEN = 'test-token';
  });

  const sampleLists = [
    { id: 'list1', name: 'To Do', pos: 1, closed: false, subscribed: false, idBoard: 'board1' },
    { id: 'list2', name: 'In Progress', pos: 2, closed: false, subscribed: false, idBoard: 'board1' },
    { id: 'list3', name: 'Done', pos: 3, closed: false, subscribed: false, idBoard: 'board1' }
  ];

  it('should filter lists by matching name (case-insensitive)', async () => {
    mockGetBoardLists.mockResolvedValueOnce({
      data: sampleLists,
      rateLimit: undefined
    });

    const result = await handleTrelloFilterLists({ boardId: 'board1', filter: 'progress' });
    const parsed = JSON.parse(result.content[0].text);

    expect(parsed.lists).toHaveLength(1);
    expect(parsed.lists[0].name).toBe('In Progress');
    expect(parsed.summary).toContain("1 list(s) matching 'progress'");
  });

  it('should return empty when no lists match', async () => {
    mockGetBoardLists.mockResolvedValueOnce({
      data: sampleLists,
      rateLimit: undefined
    });

    const result = await handleTrelloFilterLists({ boardId: 'board1', filter: 'nonexistent' });
    const parsed = JSON.parse(result.content[0].text);

    expect(parsed.lists).toHaveLength(0);
    expect(parsed.summary).toContain('0 list(s)');
  });

  it('should return all lists when filter matches multiple', async () => {
    mockGetBoardLists.mockResolvedValueOnce({
      data: sampleLists,
      rateLimit: undefined
    });

    const result = await handleTrelloFilterLists({ boardId: 'board1', filter: 'o' });
    const parsed = JSON.parse(result.content[0].text);

    // "To Do", "In Progress", "Done" - all contain 'o'
    expect(parsed.lists.length).toBeGreaterThanOrEqual(2);
  });

  it('should return error when filter is missing', async () => {
    const result = await handleTrelloFilterLists({ boardId: 'board1' });
    expect(result.isError).toBe(true);
  });
});

describe('handleArchiveCard', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.TRELLO_API_KEY = 'test-key';
    process.env.TRELLO_TOKEN = 'test-token';
  });

  it('should archive a card', async () => {
    mockUpdateCard.mockResolvedValueOnce({
      data: {
        id: 'card1',
        name: 'Archived Card',
        shortUrl: 'https://trello.com/c/card1',
        closed: true
      },
      rateLimit: undefined
    });

    const result = await handleArchiveCard({ cardId: 'card1', value: true });
    const parsed = JSON.parse(result.content[0].text);

    expect(parsed.summary).toContain('archived');
    expect(parsed.card.closed).toBe(true);
  });

  it('should unarchive a card', async () => {
    mockUpdateCard.mockResolvedValueOnce({
      data: {
        id: 'card1',
        name: 'Unarchived Card',
        shortUrl: 'https://trello.com/c/card1',
        closed: false
      },
      rateLimit: undefined
    });

    const result = await handleArchiveCard({ cardId: 'card1', value: false });
    const parsed = JSON.parse(result.content[0].text);

    expect(parsed.summary).toContain('unarchived');
    expect(parsed.card.closed).toBe(false);
  });

  it('should return error when value is missing', async () => {
    const result = await handleArchiveCard({ cardId: 'card1' });
    expect(result.isError).toBe(true);
  });
});

describe('handleTrelloCreateList', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.TRELLO_API_KEY = 'test-key';
    process.env.TRELLO_TOKEN = 'test-token';
  });

  it('should create a list with a full hex board ID without resolving', async () => {
    mockCreateList.mockResolvedValueOnce({
      data: {
        id: 'list1',
        name: 'New List',
        idBoard: '507f1f77bcf86cd799439011',
        pos: 1,
        closed: false,
        subscribed: false
      },
      rateLimit: undefined
    });

    const result = await handleTrelloCreateList({
      name: 'New List',
      idBoard: '507f1f77bcf86cd799439011'
    });
    const parsed = JSON.parse(result.content[0].text);

    expect(parsed.summary).toContain('New List');
    expect(parsed.list.name).toBe('New List');
    // Should NOT call getBoard since the ID is already a full hex
    expect(mockGetBoard).not.toHaveBeenCalled();
  });

  it('should resolve a short board ID before creating the list', async () => {
    mockGetBoard.mockResolvedValueOnce({
      data: { id: '507f1f77bcf86cd799439011', name: 'Test Board' },
      rateLimit: undefined
    });
    mockCreateList.mockResolvedValueOnce({
      data: {
        id: 'list1',
        name: 'New List',
        idBoard: '507f1f77bcf86cd799439011',
        pos: 1,
        closed: false,
        subscribed: false
      },
      rateLimit: undefined
    });

    const result = await handleTrelloCreateList({
      name: 'New List',
      idBoard: '4p1vK9O4'
    });
    const parsed = JSON.parse(result.content[0].text);

    expect(parsed.summary).toContain('New List');
    // Should call getBoard to resolve the short ID
    expect(mockGetBoard).toHaveBeenCalledWith('4p1vK9O4');
    // Should pass the resolved full ID to createList
    expect(mockCreateList).toHaveBeenCalledWith(
      expect.objectContaining({ idBoard: '507f1f77bcf86cd799439011' })
    );
  });

  it('should return error when name is missing', async () => {
    const result = await handleTrelloCreateList({ idBoard: 'board1' });
    expect(result.isError).toBe(true);
  });
});
