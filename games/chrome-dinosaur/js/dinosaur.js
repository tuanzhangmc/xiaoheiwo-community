// 赛博朋克风格
var Dinosaur = (function () {
    // 恐龙状态常量
    const STATE = {
        RUNNING: 0,
        JUMPING: 1,
        DUCKING: 2,
        DEAD: 3
    };
    
    // 恐龙属性
    var sprite = {
        left: 50,
        top: 0,
        width: 88,
        height: 94
    };
    
    // 动画帧配置
    var runFrames = [
        {x: 848, y: 2, width: 88, height: 94},
        {x: 936, y: 2, width: 88, height: 94}
    ];
    
    var duckFrames = [
        {x: 1112, y: 2, width: 118, height: 60},
        {x: 1230, y: 2, width: 118, height: 60}
    ];
    
    var deadFrame = {x: 1024, y: 2, width: 88, height: 94};
    
    // 状态变量
    var currentState = STATE.RUNNING;
    var frameIndex = 0;
    var frameTimer = 0;
    var frameRate = 10; // 帧切换速度
    
    // 跳跃相关属性
    var jump = {
        velocity: 0,
        speed: 0.6,
        maxHeight: 150,
        isJumping: false,
        originTop: 0
    };
    
    // 赛博朋克特效
    var cyberEffects = {
        neonColor: '#00f3ff',
        glowIntensity: 1,
        glitchChance: 0.02,
        isGlitching: false,
        glitchOffset: {x: 0, y: 0}
    };
    
    // 粒子效果数组
    var particles = [];
    
    // 恐龙位置
    function init(canvas) {
        sprite.top = canvas.height - sprite.height - 10;
        jump.originTop = sprite.top;
        currentState = STATE.RUNNING;
        frameIndex = 0;
        particles = [];
    }
    
    // 更新恐龙状态
    function update(deltaTime, obstacles, speed) {
        // 更新帧动画
        frameTimer++;
        if (frameTimer >= frameRate / (speed / 100)) {
            frameIndex = (frameIndex + 1) % (currentState === STATE.DUCKING ? duckFrames.length : runFrames.length);
            frameTimer = 0;
        }
        
        // 处理跳跃
        if (currentState === STATE.JUMPING) {
            jump.velocity += jump.speed;
            sprite.top += jump.velocity;
            
            // 跳跃最高下落
            if (sprite.top > jump.originTop) {
                sprite.top = jump.originTop;
                jump.velocity = 0;
                currentState = STATE.RUNNING;
                jump.isJumping = false;
            }
        }
        
        // 更新粒子效果
        updateParticles();
        
        // 随机故障效果
        cyberEffects.isGlitching = Math.random() < cyberEffects.glitchChance;
        if (cyberEffects.isGlitching) {
            cyberEffects.glitchOffset.x = (Math.random() - 0.5) * 8;
            cyberEffects.glitchOffset.y = (Math.random() - 0.5) * 4;
        } else {
            cyberEffects.glitchOffset.x = 0;
            cyberEffects.glitchOffset.y = 0;
        }
        
        // 速度变化调整
        cyberEffects.glowIntensity = 1 + Math.sin(Date.now() * 0.002) * 0.5 + (speed / 500);
    }
    
    // 绘制恐龙
    function draw(context, spriteSheet) {
        // 绘制粒子效果
        drawParticles(context);
        
        context.save();
        
        // 应用故障偏移
        context.translate(cyberEffects.glitchOffset.x, cyberEffects.glitchOffset.y);
        
        // 获取当前帧
        let currentFrame;
        if (currentState === STATE.DEAD) {
            currentFrame = deadFrame;
        } else if (currentState === STATE.DUCKING) {
            currentFrame = duckFrames[frameIndex];
        } else {
            currentFrame = runFrames[frameIndex];
        }
        
        // 绘制恐龙主体
        context.drawImage(
            spriteSheet,
            currentFrame.x, currentFrame.y,
            currentFrame.width, currentFrame.height,
            sprite.left, sprite.top,
            currentFrame.width, currentFrame.height
        );
        
        // 绘制霓虹轮廓
        drawNeonOutline(context, currentFrame);
        
        context.restore();
    }
    
    // 绘制霓虹轮廓
    function drawNeonOutline(context, frame) {
        const glowColor = [
            '#00f3ff', '#ff2a6d', '#05ffa1', '#fffc40', '#bf00ff'
        ][Math.floor(Date.now() * 0.001) % 5];
        
        context.save();
        
        // 外发光效果
        context.strokeStyle = glowColor;
        context.lineWidth = 3;
        context.globalAlpha = 0.6 * cyberEffects.glowIntensity;
        context.shadowColor = glowColor;
        context.shadowBlur = 10 * cyberEffects.glowIntensity;
        
        // 简单恐龙轮廓
        context.beginPath();
        context.moveTo(sprite.left + 10, sprite.top + 10);
        context.lineTo(sprite.left + frame.width - 10, sprite.top + 10);
        context.lineTo(sprite.left + frame.width - 5, sprite.top + frame.height - 10);
        context.lineTo(sprite.left + 5, sprite.top + frame.height - 10);
        context.closePath();
        context.stroke();
        
        // 眼部霓虹效果
        context.fillStyle = glowColor;
        context.globalAlpha = 0.8 * cyberEffects.glowIntensity;
        context.beginPath();
        context.arc(sprite.left + 30, sprite.top + 30, 5, 0, Math.PI * 2);
        context.fill();
        
        context.restore();
    }
    
    // 跳跃动作
    function jumpAction() {
        if (currentState !== STATE.JUMPING && currentState !== STATE.DEAD) {
            currentState = STATE.JUMPING;
            jump.velocity = -15;
            jump.isJumping = true;
            
            // 跳跃产生粒子
            createJumpParticles();
        }
    }
    
    // 下蹲动作
    function duck() {
        if (currentState !== STATE.JUMPING && currentState !== STATE.DEAD) {
            currentState = STATE.DUCKING;
        }
    }
    
    // 结束下蹲
    function standUp() {
        if (currentState === STATE.DUCKING) {
            currentState = STATE.RUNNING;
        }
    }
    
    // 死亡处理
    function die() {
        if (currentState !== STATE.DEAD) {
            currentState = STATE.DEAD;
            createExplosionParticles();
        }
    }
    
    // 创建跳跃粒子
    function createJumpParticles() {
        for (let i = 0; i < 8; i++) {
            particles.push({
                x: sprite.left + sprite.width / 2,
                y: sprite.top + sprite.height,
                vx: (Math.random() - 0.5) * 4,
                vy: Math.random() * 2,
                size: 2 + Math.random() * 3,
                color: ['#00f3ff', '#ff2a6d', '#05ffa1'][Math.floor(Math.random() * 3)],
                life: 15 + Math.random() * 10,
                decay: 0.9
            });
        }
    }
    
    // 创建爆炸粒子（死亡效果）
    function createExplosionParticles() {
        for (let i = 0; i < 30; i++) {
            particles.push({
                x: sprite.left + sprite.width / 2,
                y: sprite.top + sprite.height / 2,
                vx: (Math.random() - 0.5) * 8,
                vy: (Math.random() - 0.5) * 8,
                size: 3 + Math.random() * 5,
                color: ['#ff2a6d', '#ff6b00', '#fffc40'][Math.floor(Math.random() * 3)],
                life: 30 + Math.random() * 20,
                decay: 0.95
            });
        }
    }
    
    // 更新粒子
    function updateParticles() {
        for (let i = particles.length - 1; i >= 0; i--) {
            const p = particles[i];
            p.x += p.vx;
            p.y += p.vy;
            p.life--;
            p.size *= p.decay;
            
            if (p.life <= 0 || p.size <= 0.1) {
                particles.splice(i, 1);
            }
        }
    }
    
    // 绘制粒子
    function drawParticles(context) {
        particles.forEach(p => {
            context.save();
            context.fillStyle = p.color;
            context.globalAlpha = Math.min(1, p.life / 20);
            context.beginPath();
            context.arc(p.x, p.y, p.size, 0, Math.PI * 2);
            context.fill();
            
            // 粒子发光效果
            context.strokeStyle = p.color;
            context.lineWidth = 1;
            context.globalAlpha = Math.min(0.5, p.life / 40);
            context.stroke();
            context.restore();
        });
    }
    
    // 碰撞检测
    function checkCollision(obstacles) {
        if (currentState === STATE.DEAD) return false;
        
        for (let i = 0; i < obstacles.length; i++) {
            const obstacle = obstacles[i];
            if (sprite.left + sprite.width > obstacle.x &&
                sprite.left < obstacle.x + obstacle.width &&
                sprite.top + sprite.height > obstacle.y &&
                sprite.top < obstacle.y + obstacle.height) {
                return true;
            }
        }
        return false;
    }
    
    // 获取当前状态
    function getState() {
        return currentState;
    }
    
    return {
        init: init,
        update: update,
        draw: draw,
        jump: jumpAction,
        duck: duck,
        standUp: standUp,
        die: die,
        checkCollision: checkCollision,
        getState: getState,
        sprite: sprite
    };
})();
