
export interface Coord {
  x: number;
  y: number;
}

export interface Bomb {
  id: number;
  coord: Coord;
  spawnTick: number;
}

export enum Direction {
  UP,
  DOWN,
  LEFT,
  RIGHT,
}

export enum GameStatus {
  READY,
  PLAYING,
  PAUSED,
  GAME_OVER,
}

export enum PowerUpType {
  SPEED_UP = 'SPEED UP',
  SPEED_DOWN = 'SLOW DOWN',
  REVERSE_CONTROLS = 'CONFUSION',
  WALL_PASS = 'GHOST MODE',
  CUT_IN_HALF = 'SHRINK',
  BLINK = 'INVISIBILITY',
  DOUBLE_POINTS = '2X SCORE',
}

export interface ActivePowerUp {
  id: number;
  type: PowerUpType;
  duration: number; // in game ticks
}
