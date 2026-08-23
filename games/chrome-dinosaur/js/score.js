// 赛博朋克风格
var Score = (function () {
    // 分数属性
    var currentScore = 0;
    var highScore = localStorage.getItem('cyberDinoHighScore') || 0;
    var scoreMultiplier = 1;
    var comboCount = 0;
    var comboTimer = 0;
    
    // 数字精灵位置
    var digitPositions = [
        {x: 0, y: 0, width: 20, height: 28},   
        {x: 20, y: 0, width: 20, height: 28},  
        {x: 40, y: 0, width: 20, height: 28},  
        {x: 60, y: 0, width: 20, height: 28},  
        {x: 80, y: 0, width: 20, height: 28},  
        {x: 100, y: 0, width: 20, height: 28}, 
        {x: 120, y: 0, width: 20, height: 28}, 
        {x: 140, y: 0, width: 20, height: 28}, 
        {x: 160, y: 0, width: 20, height: 28}, 
        {x: 180, y: 0, width: 20, height: 28}  
    ];
    
    // 赛博朋克分数
    var scoreEffects = {
        neonColor: '#00f3ff',
        glowIntensity: 1,
        glitchChance: 0.05,
        isGlitching: false,
        popups: [] // 得分弹出动画
    };
    
    // 初始化分数
    function init() {
        currentScore = 0;
        scoreMultiplier = 1;
        comboCount = 0;
        comboTimer = 0;
        scoreEffects.popups = [];
    }
    
    // 更新分数
    function update(deltaTime, speed) {
        // 时间增加分数
        currentScore += Math.floor(speed * deltaTime * 0.1 * scoreMultiplier);
        
        // 更新连击
        if (comboCount > 0) {
            comboTimer--;
            if (comboTimer <= 0) {
                comboCount = 0;
                scoreMultiplier = 1;
            }
        }
        
        // 分数弹出动画
        for (let i = scoreEffects.popups.length - 1; i >= 0; i--) {
            const popup = scoreEffects.popups[i];
            popup.y -= popup.speed;
            popup.alpha -= 0.03;
            
            if (popup.alpha <= 0) {
                scoreEffects.popups.splice(i, 1);
            }
        }
        
        // 随机故障效果
        scoreEffects.isGlitching = Math.random() < scoreEffects.glitchChance;
        scoreEffects.glowIntensity = 1 + Math.sin(Date.now() * 0.003) * 0.5;
    }
    
    // 绘制当前分数
    function drawCurrentScore(canvas, context, image) {
        const scoreStr = Math.floor(currentScore).toString().padStart(5, '0');
        
        context.save();
        
        // 霓虹发光效果
        const glowColor = [
            '#00f3ff', '#ff2a6d', '#05ffa1'
        ][Math.floor(Date.now() * 0.001) % 3];
        
        context.shadowColor = glowColor;
        context.shadowBlur = 10 * scoreEffects.glowIntensity;
        
        // 绘制分数数字
        for (let i = 0; i < scoreStr.length; i++) {
            const digit = parseInt(scoreStr[i]);
            const pos = digitPositions[digit];
            
            // 故障效果偏移
            const glitchX = scoreEffects.isGlitching ? (Math.random() - 0.5) * 4 : 0;
            const glitchY = scoreEffects.isGlitching ? (Math.random() - 0.5) * 2 : 0;
            
            context.drawImage(
                image,
                pos.x, pos.y,
                pos.width, pos.height,
                canvas.width - 120 + i * 20 + glitchX, 10 + glitchY,
                pos.width, pos.height
            );
        }
        
        context.restore();
        
        // 分数弹出动画
        drawScorePopups(context);
        
        // 绘制连击倍数
        if (comboCount > 1) {
            drawComboMultiplier(context, canvas);
        }
    }
    
    // 绘制高分
    function drawHighScore(canvas, context, image) {
        const highScoreStr = Math.floor(highScore).toString().padStart(5, '0');
        
        context.save();
        context.globalAlpha = 0.7;
        
        // 绘制"HI"文本
        const hiPos = {x: 200, y: 0, width: 40, height: 28}; // 设HI精灵上的
        context.drawImage(
            image,
            hiPos.x, hiPos.y,
            hiPos.width, hiPos.height,
            canvas.width - 220, 10,
            hiPos.width, hiPos.height
        );
        
        // 绘制高分数字
        for (let i = 0; i < highScoreStr.length; i++) {
            const digit = parseInt(highScoreStr[i]);
            const pos = digitPositions[digit];
            context.drawImage(
                image,
                pos.x, pos.y,
                pos.width, pos.height,
                canvas.width - 170 + i * 20, 10,
                pos.width, pos.height
            );
        }
        
        context.restore();
    }
    
    // 绘制连击倍数
    function drawComboMultiplier(context, canvas) {
        context.save();
        
        const text = `x${comboCount}`;
        const alpha = Math.min(1, comboTimer / 30);
        
        context.fillStyle = '#ff2a6d';
        context.globalAlpha = alpha;
        context.font = '24px Cyberpunk, monospace';
        context.shadowColor = '#ff2a6d';
        context.shadowBlur = 10;
        context.fillText(text, canvas.width - 120, 50);
        
        context.restore();
    }
    
    // 分数弹出动画
    function drawScorePopups(context) {
        scoreEffects.popups.forEach(popup => {
            context.save();
            
            context.fillStyle = popup.color;
            context.globalAlpha = popup.alpha;
            context.font = '16px Cyberpunk, monospace';
            context.shadowColor = popup.color;
            context.shadowBlur = 5;
            context.fillText(popup.text, popup.x, popup.y);
            
            context.restore();
        });
    }
    
    // 添加分数
    function addPoints(points, x, y) {
        currentScore += points * scoreMultiplier;
        
        // 分数弹出效果
        scoreEffects.popups.push({
            text: `+${points * scoreMultiplier}`,
            x: x,
            y: y,
            speed: 1.5,
            alpha: 1,
            color: ['#00f3ff', '#ff2a6d', '#05ffa1'][Math.floor(Math.random() * 3)]
        });
        
        // 增加连击
        comboCount++;
        if (comboCount > 1) {
            scoreMultiplier = Math.min(5, 1 + Math.floor(comboCount / 5));
            comboTimer = 60; // 1秒(假设60fps)
        }
        
        // 更新高分
        if (currentScore > highScore) {
            highScore = currentScore;
            localStorage.setItem('cyberDinoHighScore', highScore);
        }
    }
    
    // 获取当前分数
    function getCurrentScore() {
        return Math.floor(currentScore);
    }
    
    // 获取高分
    function getHighScore() {
        return Math.floor(highScore);
    }
    
    return {
        init: init,
        update: update,
        drawCurrentScore: drawCurrentScore,
        drawHighScore: drawHighScore,
        addPoints: addPoints,
        getCurrentScore: getCurrentScore,
        getHighScore: getHighScore
    };
})();
