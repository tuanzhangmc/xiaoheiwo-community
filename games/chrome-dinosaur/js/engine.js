/**
 * Created by baobaobao on 2016/7/28.
 */

function getTimeNow() {
    return +new Date();
}

var Game = {
    gameName: '',   //游戏名称
    canvasId: '',  //画布Id

    canvas: null,
    context: null,

    sprites: [],  //精灵对象数组
    shapes: [], // 模拟精灵的形

    startTime: 0,   //游戏开始时间
    lastTime: 0,  // 一帧时间节点
    gameTime: 0,  //游戏持续时间
    frameTime: 0, // 一帧画面运行

    fps:0,  //游戏实际帧数
    START_FPS: 60, // 游戏开始帧数
    startedPauseAt: 0, // 游戏暂停时间
    PAUSE_TIMEOUT: 100,  //暂停时游戏刷新频率 1000/100 = 10 fps/s

    paused: false,
    loading: true,  // 游戏加载状态
    gameOver: false,  // 游戏结束
    passGame: false, // 游戏通关

    //初始化 Game 对象
    init: function (name,canvasId) {
        this.gameName = name;
        this.canvasId = canvasId;
        this.canvas = document.getElementById(canvasId);
        this.context = this.canvas.getContext('2d');

        this.soundInit();
        this.keyEventInit();
    },

    start: function () {
        var self = this;
        this.startTime = getTimeNow();  // 记录游戏开始
        requestAnimationFrame(function (time) {
            self.animate(time);
        });
    },

    //更新 fps/gameTime/lastTime
    tick: function (time) {
        this.updateFrameRate(time);
        this.lastTime = time;
    },
    //计算当前 fps
    updateFrameRate: function (time) {
        if (this.lastTime === 0){
            this.fps = this.START_FPS;
        }else{

            // 这里做一下
            // time来不变化lastTime
            var frameTime = (time - this.lastTime)/1000;
            this.frameTime = frameTime>0 && frameTime < 0.5?frameTime:0;
            this.fps = 1/this.frameTime;
        }
    },
    //切换 运行/暂停 状态
    togglePaused: function () {
        var now = getTimeNow();

        this.paused = !this.paused;
        if (!this.paused){
            // 调整一帧时间
            this.lastTime = this.lastTime + now- this.startedPauseAt;
        }else{
            this.startedPauseAt = now;
        }
    },

    animate: function (time) {
        var self = this;
        if (this.gameOver){  //如果游戏结束，则停止动画
            return;
        }
        if (this.paused){
            //暂停状态
            //设置 PAUSE_TIMEOUT 刷新一次，减轻CPU的压力
            setTimeout(function () {
                self.animate(time);
            },this.PAUSE_TIMEOUT);
        }else{
            //游戏状态
            this.tick(time);  //更新fps，gameTime
            this.clearScreen();  // 准备下一帧画

            this.startAnimate(time);
            this.paintUnderSprites();
            this.paintOverSprites();
            this.paintShapes();

            this.updateSprites(time);   // 精灵对象的行
            this.paintSprites(time);    //画精灵对象

            this.endAnimaet();

            requestAnimationFrame(function (time) {
                self.animate(time);
            });
        }
    },

    clearScreen:function () {
        this.context.clearRect(0,0,this.canvas.width,this.canvas.height);
    },

    // 每一帧变化
    pixelsPerFrame: function (velocity) {
        return velocity/this.fps;
    },

    // 按照需求重写
    startAnimate: function () {},
    paintUnderSprites: function () {},
    paintOverSprites: function () {},
    endAnimate: function () {},
    over: function () {},
    restart: function () {},
    pass: function () {},
    destroy: function () {},

    /* 图片加载属性 */
    imageLoadingProgressCallback: null,
    images: [],  //键-URL / 值-image对象
    imageUrls: [],  // 加载的图片URL
    imagesLoaded: 0,  // 加载成功计数
    imagesFailedToLoad: 0, // 加载失败计数
    imagesIndex: 0,
    // URL相对的图
    getImage: function (imageUrl) {
        return this.images[imageUrl];
    },
    // 图片加载成功
    imageLoadedCallback: function () {
        this.imagesLoaded++;
    },
    // 图片加载失败
    imageLoadErrorCallback: function (e) {
        this.imagesFailedToLoad++;
    },
    //加载图片方法
    loadImage: function (imageUrl) {
        var image = new Image(),
            self = this;

        image.src = imageUrl;
        image.addEventListener('load', function (e) {
            self.imageLoadedCallback(e);
        });
        image.addEventListener('error', function (e) {
            self.imageLoadErrorCallback(e);
        });

        this.images[imageUrl] = image;
    },
    // 加载下一图片
    // 图片数组加载
    loadImages: function () {
        if (this.imagesIndex < this.imageUrls.length){
            this.loadImage(this.imageUrls[this.imagesIndex]);
            this.imagesIndex++;
        }
        // 百分比
        //完成百分比 = （（失败数+成功数）/ 图片总数 ）* 100%
        return (this.imagesLoaded+this.imagesFailedToLoad)/this.imageUrls.length*100;
    },
    // 图片URL队列
    // 图片loadImages加载
    queueImage: function (imageUrl) {
        this.imageUrls.push(imageUrl);
    },

    /* 声音加载属性 */
    soundOn: true,  //音频开启状态
    soundChannels: [], //音频通道
    audio: null,
    NUM_SOUND_CHANNELS: 10, //音频通道数

    //初始化音频
    soundInit: function () {
        this.audio = new Audio();

        for (var i=0;i<this.NUM_SOUND_CHANNELS;i++){
            var audio = new Audio();
            this.soundChannels.push(audio);
        }
    },
    // 查询浏览器的
    canPlayOggVorbis: function () {
        return '' !== this.audio.canPlayType('audio/ogg; codecs="vorbis"');
    },
    
    canPlayMp4: function () {
        return '' !== this.audio.canPlayType('audio/mp4');
    },
    // 未被占用声音
    getAvailableSoundChannel: function () {
        var audio;

        for(var i=0;i<this.NUM_SOUND_CHANNELS;i++){
            audio = this.soundChannels[i];
            if (audio.played && audio.played.length>0){
                if (audio.ended){
                    return audio;
                }
            }else{
                if (!audio.ended){
                    return audio;
                }
            }
        }
        return undefined; // 通道
    },
    // 选择未被占用
    playSound:function (id) {
        var track = this.getAvailableSoundChannel(),
            element = document.getElementById(id);


        if (track && element){
            track.src = element.src;
            track.load();
            track.play();
        }
    },


    /****************************************************************************************
     *                              键盘事件
     ****************************************************************************************/
    keysListeners: [], // 压入数组对象
    // 键盘事件
    keyEventInit: function() {
        var self = this;



        window.addEventListener('keydown',function (e) {
            self.keyPressed(e);
        });
    },
    // 事件压入keyListeners
    addKeyListener: function (keyAndListener) {
        this.keysListeners.push(keyAndListener);
    },
    // 键对应事件
    findKeyListener: function (key) {
        var listener;

        this.keysListeners.forEach(function (keyAndListener) {
            var currentKey = keyAndListener.key;
            if (currentKey === key){
                listener = keyAndListener.listener;
            }
        });
        return listener;
    },
    //查找键位相对应的监听事件，并调用其方法
    keyPressed: function (e) {
        var listener,key;

        switch (e.keyCode){
            // 这里加入希望
            case 32: key='space'; break;
            case 83: key='s'; break;
            case 80: key='p'; break;
            case 82: key='restart'; break;
            case 37: key='left arrow'; break;
            case 39: key='right arrow'; break;
            case 38: key='up arrow'; break;
            case 40: key='down arrow'; break;
        }
        listener = this.findKeyListener(key);
        if (listener){
            listener();
        }
    },

    /****************************************************************************************
     *                  最高分（注：如需要修改代码设置成高分榜）
     ****************************************************************************************/
    HIGH_SCORES_SUFFIX: '_highscores',
    score: 0,  //当前游戏分数
    highestScore: 0, // 游戏历史最高
    // 高分数据
    getHighScores: function () {
        var key = this.gameName+this.HIGH_SCORES_SUFFIX,
            highScoresString = sessionStorage[key];  // 这里选择sessionStorage
            //如果最高分不存在，则初始化为0
            if(highScoresString === undefined){
                sessionStorage[key] = 0;
            }
            return sessionStorage[key];
    },
    //设置最高分
    setHighScore: function (highScore) {
        var key = this.gameName + this.HIGH_SCORES_SUFFIX;
        var highestScore = this.getHighScores(); // 历史最高
        if( highScore > highestScore){  //判断是否为当前最高分，是则将其替换
            sessionStorage[key] = highScore;
            this.highestScore = highScore;
        }
    },
    //清空高分榜
    clearHighScores: function () {
        localStorage[this.gameName + this.HIGH_SCORES_SUFFIX] = JSON.stringify([]);
    },

    /****************************************************************************************
     *                                  Sprites
     ****************************************************************************************/
    // 精灵对象
    // 游戏引擎animateupdate
    addSprite: function (sprite) {
        this.sprites.push(sprite);
    },
    // 精灵名字精灵
    getSprite: function (name) {
        for(var i=0,len=this.sprites.length;i<len;i++){
            if (this.sprites[i].name === name){
                return this.sprites[i];
            }
        }
        return null;
    },
    // 精灵对象
    updateSprites: function (time) {
        for(var i=0,len=this.sprites.length;i<len;i++){
            var sprite = this.sprites[i];
            sprite.update(this.context, time, this.frameTime);  // update精灵对象
        }
    },
    // 可见精灵对象
    paintSprites: function () {
        var len,sprite;
        for(var i=1;i<this.sprites.length;i++){

            sprite = this.sprites[i];
            // 精灵对象移出
            // 我大致取值
            if (sprite.left < -100 ){
                this.sprites.splice(i,1);
                this.shapes.splice(i,1);
            }
        }

        for(i=0,len=this.sprites.length;i<len;i++){
            sprite = this.sprites[i];
            if (sprite.visible){
                sprite.paint(this.context);
            }
        }
    },
    /****************************************************************************************
     *                                  Shape
     ****************************************************************************************/
    // 模拟精灵的形
    addShape: function (shape) {
        this.shapes.push(shape);
    },
    //绘制模拟形状
    paintShapes: function () {
        for(var i=0,len=this.shapes.length;i<len;i++){
            var shape = this.shapes[i];
            if (shape.visible){
                shape.stroke(this.context);
                shape.fill(this.context);
            }
        }
    },

    /****************************************************************************************
     *                                  碰撞检测函数
     ****************************************************************************************/
    detectCollisions: function () {}

};

