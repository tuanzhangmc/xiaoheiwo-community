/**
 * Created by baobaobao on 2016/7/27.
 */


/* 精灵对象 */
var SpriteSheetPainter = {
    image: null,   //Sprite图片
    cells: [],     // Sprite不同帧对应
    cellIndex: 0,  //当前显示帧数

    // 包括图片坐标
    init: function (image,cells) {
        this.image = image;
        this.cells = cells;
    },
    // 一次改变一帧
    advance:function () {
        if (this.cellIndex === this.cells.length-1){
            this.cellIndex = 0;
        }else{
            this.cellIndex++;
        }
    },
    // 帧图
    paint:function (sprite, context) {
        var cell = this.cells[this.cellIndex];
        context.save();
        context.drawImage(this.image,cell.left,cell.top,cell.width,cell.height,
                            sprite.left,sprite.top,cell.drawWidth,cell.drawHeight);
        context.restore();
    }
};


/* 静态图像对象 */
var ImagePainter = {
    cell: null,  // 图片对象坐标
    image: null,  //Sprite图片

    // Sprite图片属性
    init: function (image) {
        this.image = image;
    },
    //绘制静态图像
    // 图片资源Sprite
    paint: function (sprite,context) {

        context.save();
        context.drawImage(this.image,this.cell.left,this.cell.top,this.cell.width,this.cell.height,
            sprite.left,sprite.top,this.cell.drawWidth,this.cell.drawHeight);
        context.restore();
    }
};


/****************************************************************************
 *                  精灵对象（两个基础属性： 1.绘制对象 2.行为对象）
 ***************************************************************************/
var Sprite = {
    name: '',
    painter: undefined,
    shape: null,

    top: 0,
    left: 0,
    width: 0,
    height: 0,
    velocityX: 0,
    velocityY: 0,

    visible: true,
    shapeVisible: false,
    animating: false,
    behaviors: [],

    // 精灵图像
    // 具体图像帧的
    paint: function (context) {
         if (this.painter !== undefined && this.visible){
             this.painter.paint(this,context);
         }
    },
    // 精灵对象有的
    //行为可以为 水平移动/帧数变化/...
    update:function (context, time, frameTime) {
        for(var i=0;i<this.behaviors.length;i++){
            this.behaviors[i].execute(this,context,time,frameTime);
        }
    },

    /*************************************************************************************
     *                            形状属性
     *************************************************************************************/
    //绘制矩形
    initShape: function (left,top,width,height) {
        var polygonPoints = [
            new Point(left, top),
            new Point(left, top + height),
            new Point(left + width, top + height),
            new Point(left + width, top),
            new Point(left, top)
        ];


        var polygon = new Polygon(this.shapeVisible);
        for (var i = 0, len = polygonPoints.length; i < len; i++) {
            polygon.addPoint(polygonPoints[i].x, polygonPoints[i].y);
        }
        this.shape = polygon;
        this.shape.fillStyle = 'orange';
    },
    //绘制多边形（这里针对小恐龙）
    initShape2: function (obj) {
        var polygonPoints = [];
        for(var i=0,len=obj.length;i<obj.length;i++){
            polygonPoints.push(new Point(obj[i].x, obj[i].y));
        }

        var polygon = new Polygon(this.shapeVisible);
        for (i = 0,len = polygonPoints.length; i < len; i++) {
            polygon.addPoint(polygonPoints[i].x, polygonPoints[i].y);
        }
        this.shape = polygon;
        this.shape.fillStyle = 'orange';
    },
    // 模拟碰撞形状
    setVisible: function (visible) {
        this.shapeVisible = visible;
    }
};
