
import React, { useState, useEffect, useReducer, useCallback, useRef } from 'react';
import { Coord, Direction, GameStatus, PowerUpType, ActivePowerUp, Bomb } from './types';
import { GRID_SIZE, INITIAL_SPEED_MS, POWER_UPS, POWER_UP_DURATION_TICKS, BLINK_RATE_TICKS, MAX_SPEED_MS, MIN_SPEED_MS, SPEED_CHANGE_MS, NEON_COLORS, INITIAL_SNAKE_LENGTH, BOMB_LIFESPAN_TICKS, BOMB_SPAWN_INTERVAL_TICKS } from './constants';
import { audioService } from './services/audioService';

// --- UTILITY FUNCTIONS ---
const getRandomCoord = (exclude: Coord[] = []): Coord => {
    let newCoord: Coord;
    do {
        newCoord = {
            x: Math.floor(Math.random() * GRID_SIZE),
            y: Math.floor(Math.random() * GRID_SIZE),
        };
    } while (exclude.some(c => c.x === newCoord.x && c.y === newCoord.y));
    return newCoord;
};

const getRandomItem = <T,>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];

// --- GAME STATE & REDUCER ---

interface GameState {
    status: GameStatus;
    snake: Coord[];
    direction: Direction;
    nextDirection: Direction;
    food: Coord;
    remedyFood: Coord | null;
    bombs: Bomb[];
    speed: number;
    score: number;
    highScore: number;
    activePowerUps: ActivePowerUp[];
    snakeColor: string;
    tick: number; // a counter for timed effects
    isMusicMuted: boolean;
}

type GameAction =
    | { type: 'START_GAME' }
    | { type: 'CHANGE_DIRECTION'; payload: Direction }
    | { type: 'GAME_TICK' }
    | { type: 'RESET' }
    | { type: 'TOGGLE_PAUSE' }
    | { type: 'TOGGLE_MUTE' };

const createInitialState = (): GameState => {
    const startSnake: Coord[] = [];
    const startX = Math.floor(GRID_SIZE / 2);
    const startY = Math.floor(GRID_SIZE / 2);
    for(let i=0; i < INITIAL_SNAKE_LENGTH; i++) {
        startSnake.push({ x: startX - i, y: startY });
    }

    return {
        status: GameStatus.READY,
        snake: startSnake,
        direction: Direction.RIGHT,
        nextDirection: Direction.RIGHT,
        food: getRandomCoord(startSnake),
        remedyFood: null,
        bombs: [],
        speed: INITIAL_SPEED_MS,
        score: 0,
        highScore: parseInt(localStorage.getItem('snakeHighScore') || '0', 10),
        activePowerUps: [],
        snakeColor: 'cyan',
        tick: 0,
        isMusicMuted: false,
    };
};

const gameReducer = (state: GameState, action: GameAction): GameState => {
    switch (action.type) {
        case 'START_GAME':
            if (state.status === GameStatus.PLAYING) return state;
            audioService.initialize();
            audioService.startMusic();
            return { 
                ...createInitialState(), 
                status: GameStatus.PLAYING, 
                highScore: state.highScore,
                isMusicMuted: state.isMusicMuted
            };

        case 'TOGGLE_PAUSE':
            if (state.status === GameStatus.PLAYING) return { ...state, status: GameStatus.PAUSED };
            if (state.status === GameStatus.PAUSED) return { ...state, status: GameStatus.PLAYING };
            return state;

        case 'TOGGLE_MUTE':
            const isMuted = audioService.toggleMute();
            return { ...state, isMusicMuted: isMuted };

        case 'CHANGE_DIRECTION': {
            if (state.status !== GameStatus.PLAYING) return state;
            
            const { direction } = state;
            const isControlsReversed = state.activePowerUps.some(p => p.type === PowerUpType.REVERSE_CONTROLS);

            let newDirection = action.payload;

            if (isControlsReversed) {
                if (newDirection === Direction.UP) newDirection = Direction.DOWN;
                else if (newDirection === Direction.DOWN) newDirection = Direction.UP;
                else if (newDirection === Direction.LEFT) newDirection = Direction.RIGHT;
                else if (newDirection === Direction.RIGHT) newDirection = Direction.LEFT;
            }

            const isOpposite = (
                (newDirection === Direction.UP && direction === Direction.DOWN) ||
                (newDirection === Direction.DOWN && direction === Direction.UP) ||
                (newDirection === Direction.LEFT && direction === Direction.RIGHT) ||
                (newDirection === Direction.RIGHT && direction === Direction.LEFT)
            );

            if (!isOpposite) {
                return { ...state, nextDirection: newDirection };
            }
            return state;
        }

        case 'GAME_TICK': {
            if (state.status !== GameStatus.PLAYING) return state;

            let { snake, food, remedyFood, bombs, score, snakeColor, tick } = { ...state };
            let direction = state.nextDirection;

            const activeTypes = new Set(state.activePowerUps.map(p => p.type));
            const canCrossWalls = activeTypes.has(PowerUpType.WALL_PASS);
            const pointMultiplier = activeTypes.has(PowerUpType.DOUBLE_POINTS) ? 2 : 1;

            let speed = INITIAL_SPEED_MS;
            state.activePowerUps.forEach(p => {
                if (p.type === PowerUpType.SPEED_UP) speed = Math.max(MAX_SPEED_MS, speed - SPEED_CHANGE_MS);
                if (p.type === PowerUpType.SPEED_DOWN) speed = Math.min(MIN_SPEED_MS, speed + SPEED_CHANGE_MS);
            });

            let activePowerUps = state.activePowerUps
                .map(p => ({ ...p, duration: p.duration - 1 }))
                .filter(p => p.duration > 0);
             
            const newHead = { ...snake[0] };
            switch (direction) {
                case Direction.UP: newHead.y -= 1; break;
                case Direction.DOWN: newHead.y += 1; break;
                case Direction.LEFT: newHead.x -= 1; break;
                case Direction.RIGHT: newHead.x += 1; break;
            }
            
            if (canCrossWalls) {
                if (newHead.x < 0) newHead.x = GRID_SIZE - 1;
                if (newHead.x >= GRID_SIZE) newHead.x = 0;
                if (newHead.y < 0) newHead.y = GRID_SIZE - 1;
                if (newHead.y >= GRID_SIZE) newHead.y = 0;
            } else if (newHead.x < 0 || newHead.x >= GRID_SIZE || newHead.y < 0 || newHead.y >= GRID_SIZE) {
                audioService.playGameOverSound();
                audioService.stopMusic();
                const newHighScore = Math.max(state.highScore, score);
                localStorage.setItem('snakeHighScore', String(newHighScore));
                return { ...state, status: GameStatus.GAME_OVER, highScore: newHighScore };
            }

            // Filter out expired bombs (explosion) before checking for collisions
            let liveBombs = bombs.filter(bomb => (tick - bomb.spawnTick) < BOMB_LIFESPAN_TICKS);

            const isSelfCollision = snake.some(s => s.x === newHead.x && s.y === newHead.y);
            const isBombCollision = liveBombs.some(b => b.coord.x === newHead.x && b.coord.y === newHead.y);

            if (isSelfCollision || isBombCollision) {
                 if (isBombCollision) audioService.playBombSound();
                 else audioService.playGameOverSound();
                 audioService.stopMusic();
                 const newHighScore = Math.max(state.highScore, score);
                 localStorage.setItem('snakeHighScore', String(newHighScore));
                 return { ...state, status: GameStatus.GAME_OVER, highScore: newHighScore, bombs: liveBombs };
            }
            
            const newSnake = [newHead, ...snake];
            let eaten = false;

            if (remedyFood && newHead.x === remedyFood.x && newHead.y === remedyFood.y) {
                score += 25;
                audioService.playCleanseSound();
                remedyFood = null;
                eaten = true;
                activePowerUps = activePowerUps.filter(p => ![PowerUpType.BLINK, PowerUpType.REVERSE_CONTROLS, PowerUpType.SPEED_DOWN].includes(p.type));
            }

            if (newHead.x === food.x && newHead.y === food.y) {
                score += (10 * pointMultiplier);
                audioService.playEatSound();
                eaten = true;
                
                const allObjects = [...newSnake, ...liveBombs.map(b => b.coord), remedyFood].filter(Boolean) as Coord[];
                food = getRandomCoord(allObjects);

                audioService.playPowerUpSound();
                const newPowerUpType = getRandomItem(POWER_UPS);
                const newPowerUp: ActivePowerUp = { id: Date.now(), type: newPowerUpType, duration: POWER_UP_DURATION_TICKS };

                if (newPowerUpType === PowerUpType.SPEED_UP) {
                    const slowIndex = activePowerUps.findIndex(p => p.type === PowerUpType.SPEED_DOWN);
                    if (slowIndex > -1) activePowerUps.splice(slowIndex, 1);
                    else activePowerUps.push(newPowerUp);
                } else if (newPowerUpType === PowerUpType.SPEED_DOWN) {
                    const fastIndex = activePowerUps.findIndex(p => p.type === PowerUpType.SPEED_UP);
                    if (fastIndex > -1) activePowerUps.splice(fastIndex, 1);
                    else activePowerUps.push(newPowerUp);
                } else if (newPowerUpType === PowerUpType.CUT_IN_HALF) {
                    const halfLength = Math.max(2, Math.ceil(newSnake.length / 2));
                    while (newSnake.length > halfLength) newSnake.pop();
                    activePowerUps.push({ ...newPowerUp, duration: 80 }); 
                } else {
                    activePowerUps = activePowerUps.filter(p => p.type !== newPowerUpType);
                    activePowerUps.push(newPowerUp);
                }
                
                snakeColor = getRandomItem(NEON_COLORS);

                const hasBadEffect = activePowerUps.some(p => [PowerUpType.BLINK, PowerUpType.REVERSE_CONTROLS, PowerUpType.SPEED_DOWN].includes(p.type));
                if (!remedyFood && hasBadEffect && Math.random() < 0.33) {
                    remedyFood = getRandomCoord([...allObjects, food]);
                }
            } 
            
            if (!eaten) {
                newSnake.pop();
            }

            // Spawn a new bomb periodically
            if (tick > 0 && tick % BOMB_SPAWN_INTERVAL_TICKS === 0 && liveBombs.length < 10) {
                 const allObjects = [...newSnake, ...liveBombs.map(b => b.coord), food, remedyFood].filter(Boolean) as Coord[];
                 liveBombs.push({
                     id: Date.now(),
                     coord: getRandomCoord(allObjects),
                     spawnTick: tick
                 });
            }

            return {
                ...state,
                snake: newSnake,
                food,
                remedyFood,
                bombs: liveBombs,
                direction,
                speed,
                score,
                activePowerUps,
                snakeColor,
                tick: tick + 1,
            };
        }
        
        case 'RESET':
          audioService.stopMusic();
          return createInitialState();

        default:
            return state;
    }
};


// --- CUSTOM HOOKS ---
const useInterval = (callback: () => void, delay: number | null) => {
    const savedCallback = useRef<() => void | undefined>(undefined);

    useEffect(() => {
        savedCallback.current = callback;
    }, [callback]);

    useEffect(() => {
        const tick = () => {
            if (savedCallback.current) {
                savedCallback.current();
            }
        };
        if (delay !== null) {
            const id = setInterval(tick, delay);
            return () => clearInterval(id);
        }
    }, [delay]);
};


// --- UI COMPONENTS ---
interface BombCellProps {
    bomb: Bomb;
    currentTick: number;
}

const BombCell: React.FC<BombCellProps> = ({ bomb, currentTick }) => {
    const ticksRemaining = BOMB_LIFESPAN_TICKS - (currentTick - bomb.spawnTick);
    const progress = Math.max(0, ticksRemaining / BOMB_LIFESPAN_TICKS);
    const isNearExplosion = progress < 0.25; // last 25% of life

    const circumference = 2 * Math.PI * 45; // r=45
    const dashoffset = circumference * (1 - progress);

    return (
        <div className={`w-full h-full relative flex items-center justify-center ${isNearExplosion ? 'animate-pulse' : ''}`}>
            {/* Fix: The theme() function in Tailwind arbitrary values should not have its argument quoted. */}
            <div className="absolute w-full h-full bg-red-500 shadow-[0_0_12px_theme(colors.red.500)] rounded-full"></div>
            <svg className="absolute w-full h-full" viewBox="0 0 100 100" style={{ transform: 'rotate(-90deg)' }}>
                <circle cx="50" cy="50" r="45" fill="none" stroke="rgba(255, 255, 255, 0.2)" strokeWidth="10" />
                <circle
                    cx="50" cy="50" r="45"
                    fill="none"
                    stroke="white"
                    strokeWidth="10"
                    strokeDasharray={circumference}
                    strokeDashoffset={dashoffset}
                    style={{ transition: 'stroke-dashoffset 0.15s linear' }}
                    strokeLinecap="round"
                />
            </svg>
        </div>
    );
};

interface GameBoardProps {
    state: GameState;
}

const GameBoard: React.FC<GameBoardProps> = ({ state }) => {
    const { snake, food, remedyFood, bombs, snakeColor, tick, status, activePowerUps } = state;
    const isBlinking = activePowerUps.some(p => p.type === PowerUpType.BLINK);

    const renderCellContent = (x: number, y: number): React.ReactNode => {
        const isHead = snake[0].x === x && snake[0].y === y;
        const isBody = snake.slice(1).some(segment => segment.x === x && segment.y === y);
        const isFood = food.x === x && food.y === y;
        const isRemedyFood = remedyFood && remedyFood.x === x && remedyFood.y === y;
        const bombData = bombs.find(bomb => bomb.coord.x === x && bomb.coord.y === y);
        
        if (isBlinking && status === GameStatus.PLAYING) {
            if (tick % BLINK_RATE_TICKS < BLINK_RATE_TICKS / 2) {
                if (isHead || isBody) return null;
            }
        }

        // Fix: The theme() function in Tailwind arbitrary values should not have its argument quoted.
        if (isHead) return <div className={`w-full h-full bg-${snakeColor}-400 shadow-[0_0_8px_theme(colors.${snakeColor}.400)] rounded-sm`}></div>;
        if (isBody) return <div className={`w-full h-full bg-${snakeColor}-600 shadow-[0_0_6px_theme(colors.${snakeColor}.600)] rounded-sm`}></div>;
        if (isFood) return <div className="w-full h-full bg-fuchsia-500 shadow-[0_0_12px_theme(colors.fuchsia.500)] rounded-full animate-pulse"></div>;
        if (isRemedyFood) return <div className="w-full h-full bg-sky-400 shadow-[0_0_12px_theme(colors.sky.400)] rounded-md animate-pulse"></div>;
        if (bombData) return <BombCell bomb={bombData} currentTick={tick} />;
        return null;
    };

    return (
        <div 
            className="grid border-2 bg-black bg-opacity-40 aspect-square w-full"
            style={{ 
                gridTemplateColumns: `repeat(${GRID_SIZE}, 1fr)`,
                gridTemplateRows: `repeat(${GRID_SIZE}, 1fr)`,
                borderColor: `var(--neon-${state.snakeColor})`,
                boxShadow: `0 0 20px var(--neon-${state.snakeColor}), inset 0 0 10px color-mix(in srgb, var(--neon-${state.snakeColor}) 40%, black)`,
            }}
        >
            {Array.from({ length: GRID_SIZE * GRID_SIZE }).map((_, i) => (
                <div key={i} className="aspect-square">
                    {renderCellContent(i % GRID_SIZE, Math.floor(i / GRID_SIZE))}
                </div>
            ))}
        </div>
    );
};

const EffectStack: React.FC<{ powerUps: ActivePowerUp[] }> = ({ powerUps }) => {
    const getEffectName = (type: PowerUpType) => {
      switch(type) {
        case PowerUpType.SPEED_UP: return '+1 SPEED';
        case PowerUpType.SPEED_DOWN: return '-1 SPEED';
        case PowerUpType.WALL_PASS: return 'GHOST';
        case PowerUpType.BLINK: return 'BLINK';
        case PowerUpType.REVERSE_CONTROLS: return 'CONFUSE';
        case PowerUpType.DOUBLE_POINTS: return '2x SCORE';
        case PowerUpType.CUT_IN_HALF: return 'SHRUNK!';
        default: return type;
      }
    }
    const isBad = (type: PowerUpType) => [PowerUpType.SPEED_DOWN, PowerUpType.REVERSE_CONTROLS, PowerUpType.BLINK].includes(type);

    return (
      <div className="w-full h-full flex flex-col text-center">
        {/* Fix: The theme() function in Tailwind arbitrary values should not have its argument quoted. */}
        <h3 className="text-lg text-yellow-400 [text-shadow:0_0_5px_theme(colors.yellow.400)] mb-2 flex-shrink-0">EFFECTS</h3>
        <div className="flex-grow p-2 border-2 border-gray-700 bg-black bg-opacity-40 flex flex-col items-center overflow-y-auto">
            {powerUps.length === 0 && <p className="text-gray-500 mt-4">None</p>}
            {powerUps.map(p => (
                <div key={p.id} className={`my-1 px-2 py-1 rounded w-full text-sm ${isBad(p.type) ? 'bg-red-900 text-red-300' : 'bg-green-900 text-lime-300'}`}>
                   {getEffectName(p.type)}
                </div>
            ))}
        </div>
      </div>
    );
};

const ArrowPad: React.FC<{ onDirectionChange: (dir: Direction) => void }> = ({ onDirectionChange }) => {
    const ArrowButton: React.FC<{
        direction: Direction,
        gridClass: string,
        children: React.ReactNode
    }> = ({ direction, gridClass, children }) => (
        <button
            onTouchStart={(e) => { e.preventDefault(); onDirectionChange(direction); }}
            onClick={() => onDirectionChange(direction)}
            // Fix: The theme() function in Tailwind arbitrary values should not have its argument quoted.
            className={`bg-gray-800 bg-opacity-50 border-2 border-cyan-700 rounded-md flex items-center justify-center text-cyan-400 text-3xl shadow-[0_0_10px_theme(colors.cyan.700)] active:bg-cyan-500 active:text-black ${gridClass}`}
            aria-label={`Move ${Direction[direction].toLowerCase()}`}
        >
            {children}
        </button>
    );

    return (
        <div className="w-48 h-full grid grid-cols-3 grid-rows-3 gap-1 flex-shrink-0">
            <ArrowButton direction={Direction.UP} gridClass="col-start-2">▲</ArrowButton>
            <ArrowButton direction={Direction.LEFT} gridClass="row-start-2">◀</ArrowButton>
            <ArrowButton direction={Direction.RIGHT} gridClass="row-start-2 col-start-3">▶</ArrowButton>
            <ArrowButton direction={Direction.DOWN} gridClass="row-start-3 col-start-2">▼</ArrowButton>
        </div>
    );
};


const GameOverOverlay: React.FC<{ score: number; onRestart: () => void; }> = ({ score, onRestart }) => (
    <div className="absolute inset-0 bg-black bg-opacity-70 flex flex-col items-center justify-center text-center backdrop-blur-sm z-10">
        {/* Fix: The theme() function in Tailwind arbitrary values should not have its argument quoted. */}
        <h2 className="text-5xl text-red-500 [text-shadow:0_0_10px_theme(colors.red.500)] mb-4">GAME OVER</h2>
        <p className="text-2xl text-white [text-shadow:0_0_5px_theme(colors.white)] mb-8">Final Score: {score}</p>
        <button onClick={onRestart} className="px-6 py-3 bg-cyan-500 text-black font-bold rounded-lg border-2 border-cyan-300 shadow-[0_0_15px_theme(colors.cyan.400)] hover:bg-cyan-400 hover:shadow-[0_0_20px_theme(colors.cyan.300)] transition-all">RESTART</button>
    </div>
);

const StartOverlay: React.FC<{ onStart: () => void; }> = ({ onStart }) => (
    <div className="absolute inset-0 bg-black bg-opacity-70 flex flex-col items-center justify-center text-center backdrop-blur-sm z-10">
        {/* Fix: The theme() function in Tailwind arbitrary values should not have its argument quoted. */}
        <h2 className="text-4xl sm:text-5xl text-cyan-400 [text-shadow:0_0_10px_theme(colors.cyan.400)] mb-6">SNAKOTIC</h2>
        <p className="text-lg text-white [text-shadow:0_0_5px_theme(colors.white)] mb-8">Use arrow keys / WASD or on-screen controls</p>
        <button onClick={onStart} className="px-8 py-4 bg-lime-500 text-black font-bold rounded-lg border-2 border-lime-300 shadow-[0_0_15px_theme(colors.lime.400)] hover:bg-lime-400 hover:shadow-[0_0_20px_theme(colors.lime.300)] transition-all text-2xl animate-pulse">START</button>
    </div>
);

const PauseOverlay: React.FC<{ onResume: () => void; }> = ({ onResume }) => (
    <div className="absolute inset-0 bg-black bg-opacity-70 flex flex-col items-center justify-center text-center backdrop-blur-sm z-10">
        {/* Fix: The theme() function in Tailwind arbitrary values should not have its argument quoted. */}
        <h2 className="text-5xl text-yellow-400 [text-shadow:0_0_10px_theme(colors.yellow.400)] mb-8 tracking-widest">PAUSED</h2>
        <button onClick={onResume} className="px-8 py-4 bg-yellow-500 text-black font-bold rounded-lg border-2 border-yellow-300 shadow-[0_0_15px_theme(colors.yellow.400)] hover:bg-yellow-400 hover:shadow-[0_0_20px_theme(colors.yellow.300)] transition-all text-xl">RESUME</button>
    </div>
);


// --- MAIN APP COMPONENT ---
const App: React.FC = () => {
    const [state, dispatch] = useReducer(gameReducer, undefined, createInitialState);

    const handleKeyDown = useCallback((e: KeyboardEvent) => {
        let direction: Direction | null = null;
        switch (e.key) {
            case 'ArrowUp': case 'w': direction = Direction.UP; break;
            case 'ArrowDown': case 's': direction = Direction.DOWN; break;
            case 'ArrowLeft': case 'a': direction = Direction.LEFT; break;
            case 'ArrowRight': case 'd': direction = Direction.RIGHT; break;
            case ' ': e.preventDefault();
                if(state.status === GameStatus.READY || state.status === GameStatus.GAME_OVER) {
                    dispatch({ type: 'START_GAME' });
                } else if (state.status === GameStatus.PLAYING || state.status === GameStatus.PAUSED) {
                    dispatch({ type: 'TOGGLE_PAUSE' });
                }
                return;
            case 'm':
            case 'M':
                e.preventDefault();
                dispatch({ type: 'TOGGLE_MUTE' });
                return;
            default: return;
        }
        e.preventDefault();
        if (direction !== null) {
            dispatch({ type: 'CHANGE_DIRECTION', payload: direction });
        }
    }, [state.status]);

    useEffect(() => {
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [handleKeyDown]);
    
    useInterval(
        () => dispatch({ type: 'GAME_TICK' }),
        state.status === GameStatus.PLAYING ? state.speed : null
    );

    // --- SWIPE HANDLERS ---
    const touchStart = useRef<Coord | null>(null);
    const touchEnd = useRef<Coord | null>(null);
    const minSwipeDistance = 30;

    const onTouchStart = (e: React.TouchEvent) => {
        touchEnd.current = null; 
        touchStart.current = {
            x: e.targetTouches[0].clientX,
            y: e.targetTouches[0].clientY
        };
    };

    const onTouchMove = (e: React.TouchEvent) => {
        touchEnd.current = {
            x: e.targetTouches[0].clientX,
            y: e.targetTouches[0].clientY
        };
    };

    const onTouchEnd = () => {
        if (!touchStart.current || !touchEnd.current) return;
        
        const distanceX = touchStart.current.x - touchEnd.current.x;
        const distanceY = touchStart.current.y - touchEnd.current.y;
        const isHorizontal = Math.abs(distanceX) > Math.abs(distanceY);

        if (isHorizontal) {
             if (Math.abs(distanceX) < minSwipeDistance) return;
             if (distanceX > 0) dispatch({ type: 'CHANGE_DIRECTION', payload: Direction.LEFT });
             else dispatch({ type: 'CHANGE_DIRECTION', payload: Direction.RIGHT });
        } else {
             if (Math.abs(distanceY) < minSwipeDistance) return;
             if (distanceY > 0) dispatch({ type: 'CHANGE_DIRECTION', payload: Direction.UP });
             else dispatch({ type: 'CHANGE_DIRECTION', payload: Direction.DOWN });
        }
    };

    // Fix: The theme() function for Tailwind CSS, when used in `className` for arbitrary values,
    // should not have its argument quoted. This refactors the code to use the correct syntax
    // and generate CSS variables for the neon colors.
    const neonColorVarsClasses = NEON_COLORS.map(
        (color) => `[--neon-${color}:theme(colors.${color}.500)]`
    ).join(' ');


    return (
        <div className={`min-h-screen bg-black flex flex-col items-center justify-center p-4 text-white ${neonColorVarsClasses}`}>
            <header className="w-full max-w-6xl text-center mb-4 relative">
                {/* Fix: The theme() function in Tailwind arbitrary values should not have its argument quoted. */}
                <h1 className={`text-3xl md:text-4xl [text-shadow:0_0_10px_theme(colors.${state.snakeColor}.500)] text-${state.snakeColor}-500 transition-colors duration-500`}>
                  Snakotic
                </h1>
                {state.isMusicMuted && (
                   <div className="absolute right-0 top-1/2 -translate-y-1/2 text-xs text-gray-500 border border-gray-700 rounded px-2 py-1">
                       MUSIC OFF
                   </div>
                )}
            </header>
            
            <main className="w-full max-w-6xl mx-auto flex flex-col md:flex-row justify-center">
                <div className="w-full max-w-2xl">
                    <div className="flex justify-between items-center text-lg md:text-xl mb-2 px-2">
                        {/* Fix: The theme() function in Tailwind arbitrary values should not have its argument quoted. */}
                        <div className={`text-${state.snakeColor}-400 [text-shadow:0_0_5px_theme(colors.${state.snakeColor}.400)]`}>SCORE: {state.score}</div>
                        <div className="text-yellow-400 [text-shadow:0_0_5px_theme(colors.yellow.400)]">HIGH: {state.highScore}</div>
                    </div>
                    <div 
                        className={`relative ${state.status === GameStatus.PLAYING ? 'touch-none' : ''}`}
                        onTouchStart={onTouchStart}
                        onTouchMove={onTouchMove}
                        onTouchEnd={onTouchEnd}
                    >
                        <GameBoard state={state} />
                        {state.status === GameStatus.READY && <StartOverlay onStart={() => dispatch({ type: 'START_GAME' })} />}
                        {state.status === GameStatus.PAUSED && <PauseOverlay onResume={() => dispatch({ type: 'TOGGLE_PAUSE' })} />}
                        {state.status === GameStatus.GAME_OVER && <GameOverOverlay score={state.score} onRestart={() => dispatch({ type: 'START_GAME' })} />}
                    </div>
                </div>
                
                {/* Desktop Effect Stack */}
                <div className="hidden md:block w-48 ml-4">
                     <EffectStack powerUps={state.activePowerUps} />
                </div>
            </main>

            {/* Mobile Controls & Effects */}
            <div className="w-full max-w-2xl md:hidden flex justify-between items-stretch mt-4 space-x-4 h-40">
                <ArrowPad onDirectionChange={(dir) => dispatch({ type: 'CHANGE_DIRECTION', payload: dir })} />
                <div className="w-2/5">
                     <EffectStack powerUps={state.activePowerUps} />
                </div>
            </div>


             <footer className="text-gray-600 text-xs mt-4 text-center">
                Use Arrow Keys, WASD, or on-screen controls. Space to start/pause. M to Mute Music.
            </footer>
        </div>
    );
};

export default App;
