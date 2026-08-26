// 赛博朋克风格
var Background = (function () {
    // 霓虹光带配置
    var neonLights = [
        {x: 200, y: 50, color: '#00f3ff', speed: 0.5, length: 300},
        {x: 600, y: 80, color: '#ff2a6d', speed: 0.7, length: 250},
        {x: 1000, y: 40, color: '#05ffa1', speed: 0.6, length: 350},
        {x: 1400, y: 60, color: '#fffc40', speed: 0.4, length: 200},
        {x: 1800, y: 30, color: '#bf00ff', speed: 0.8, length: 400}
    ];
    
    // 全息广告元素
    var holograms = [
        {x: 300, y: 100, text: "NEON TECH", color: '#00f3ff', size: 20, speed: 0.3},
        {x: 800, y: 120, text: "CYBER SHOP", color: '#ff2a6d', size: 16, speed: 0.5},
        {x: 1500, y: 90, text: "2077", color: '#05ffa1', size: 24, speed: 0.6}
    ];
    
    // 网格线条
    var gridLines = [];
    for (let i = 0; i < 50; i++) {
        gridLines.push({
            x: i * 50,
            opacity: 0.1 + Math.random() * 0.2
        });
    }
    
    // 故障效果状态
    var glitchEffect = {
        active: false,
        x: 0,
        y: 0,
        width: 0,
        height: 0,
        color: '#00f3ff',
        duration: 0
    };
    
    // 随机故障效果
    function triggerGlitch() {
        if (Math.random() < 0.02) {
            glitchEffect.active = true;
            glitchEffect.x = Math.random() * canvas.width * 0.5;
            glitchEffect.y = Math.random() * canvas.height * 0.8;
            glitchEffect.width = Math.random() * canvas.width * 0.5 + 50;
            glitchEffect.height = Math.random() * 30 + 5;
            glitchEffect.color = [
                '#00f3ff', '#ff2a6d', '#05ffa1', '#fffc40', '#bf00ff'
            ][Math.floor(Math.random() * 5)];
            glitchEffect.duration = 5 + Math.random() * 10;
        }
        
        if (glitchEffect.active) {
            glitchEffect.duration--;
            if (glitchEffect.duration <= 0) {
                glitchEffect.active = false;
            }
        }
    }
    
    // 黑客帝国风格
    function drawMatrixRain(context) {
        if (Math.random() < 0.7) return; // 70%概率不绘制，控制密度
        
        const chars = '01アイウエオカキクケコサシスセソタチツテトナニヌネノ';
        const x = Math.random() * canvas.width;
        const y = Math.random() * canvas.height;
        const size = 8 + Math.random() * 6;
        const opacity = 0.2 + Math.random() * 0.5;
        
        context.save();
        context.fillStyle = `rgba(5, 255, 161, ${opacity})`;
        context.font = `${size}px monospace`;
        context.fillText(chars[Math.floor(Math.random() * chars.length)], x, y);
        context.restore();
    }
    
    function draw(context, image, fps, speed) {
        // 深色夜空背景
        context.fillStyle = '#0d0221';
        context.fillRect(0, 0, canvas.width, canvas.height);
        
        // 远处城市剪影
        context.save();
        context.globalAlpha = 0.7;
        context.drawImage(image, 0, 0, 2400, 150, 
                         -ground.offset * 0.2, 0, 2400, 150);
        context.restore();
        
        // 近处建筑轮廓
        context.save();
        context.globalAlpha = 0.9;
        context.drawImage(image, 0, 150, 2400, 100, 
                         -ground.offset * 0.5, 50, 2400, 100);
        context.restore();
        
        // 绘制霓虹光带
        neonLights.forEach(light => {
            context.save();
            
            // 光带主线条
            context.strokeStyle = light.color;
            context.lineWidth = 2;
            const alpha = 0.8 + Math.sin(Date.now() * 0.001 * light.speed) * 0.2;
            context.globalAlpha = alpha;
            
            // 绘制主线条
            context.beginPath();
            context.moveTo(light.x - ground.offset, light.y);
            context.lineTo(light.x + light.length - ground.offset, light.y);
            context.stroke();
            
            // 绘制光晕效果
            context.strokeStyle = light.color;
            context.lineWidth = 6;
            context.globalAlpha = alpha * 0.2;
            context.stroke();
            
            // 闪烁光点
            const glowPoints = 5;
            for (let i = 0; i < glowPoints; i++) {
                const pointX = light.x + (Math.random() * light.length) - ground.offset;
                const pointSize = 1 + Math.random() * 3;
                
                context.fillStyle = light.color;
                context.globalAlpha = 0.5 + Math.random() * 0.5;
                context.beginPath();
                context.arc(pointX, light.y, pointSize, 0, Math.PI * 2);
                context.fill();
            }
            
            context.restore();
        });
        
        // 绘制全息广告
        holograms.forEach(holo => {
            context.save();
            const alpha = 0.6 + Math.sin(Date.now() * 0.001 * holo.speed) * 0.3;
            context.fillStyle = holo.color;
            context.globalAlpha = alpha;
            context.font = `${holo.size}px Cyberpunk, monospace`;
            context.shadowColor = holo.color;
            context.shadowBlur = 10;
            context.fillText(holo.text, holo.x - ground.offset * 0.8, holo.y);
            context.restore();
        });
        
        // 金属网格地面
        context.save();
        context.translate(-ground.offset, 0);
        
        // 绘制地面纹理
        context.drawImage(image, ground.coordinate.x, ground.coordinate.y, 
                         2400, ground.coordinate.height, 
                         0, canvas.height - ground.coordinate.height,
                         2400, ground.coordinate.height);
        
        // 绘制网格线
        context.strokeStyle = 'rgba(0, 243, 255, 0.1)';
        context.lineWidth = 1;
        
        gridLines.forEach(line => {
            context.beginPath();
            context.moveTo(line.x, canvas.height - ground.coordinate.height);
            context.lineTo(line.x, canvas.height);
            context.stroke();
        });
        
        // 扫描效果
        context.fillStyle = 'rgba(0, 243, 255, 0.05)';
        const scanLineY = (canvas.height - 40) + Math.sin(Date.now() * 0.01) * 10;
        for (let i = 0; i < 3; i++) {
            context.fillRect(0, scanLineY - i*2, 2400, 1);
        }
        
        context.restore();
        
        // 绘制故障效果
        triggerGlitch();
        if (glitchEffect.active) {
            context.save();
            context.fillStyle = glitchEffect.color;
            context.globalAlpha = 0.2;
            context.fillRect(glitchEffect.x, glitchEffect.y, glitchEffect.width, glitchEffect.height);
            context.restore();
        }
        
        // 矩阵字符流
        for (let i = 0; i < 15; i++) {
            drawMatrixRain(context);
        }
    }
    
    // 游戏速度增加
    function update(deltaTime, speed) {
        // 随速度增加，霓虹闪烁加快
        neonLights.forEach(light => {
            light.actualSpeed = light.speed * (1 + speed * 0.01);
        });
    }
    
    return {
        draw: draw,
        update: update
    };
})();
