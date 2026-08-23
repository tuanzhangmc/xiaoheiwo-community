/**
 * Created by baobaobao on 2016/7/23.
 */
var gulp = require('gulp');

var jshint = require('gulp-jshint');
var concat = require('gulp-concat');
var uglify = require('gulp-uglify');
var rename = require('gulp-rename');

/**
 * 检查JS文件
 * lint任务会检查 js/ 目录下的有无报错或警告
 */
gulp.task('lint',function () {
    gulp.src('./js/*.js')
        .pipe(jshint())
        .pipe(jshint.reporter('default'));
});

/* 压缩文件JS */
gulp.task('scripts', function () {
    gulp.src(['./js/score.js','./js/shapes.js','./js/sprite.js','./js/stop-watch.js','./js/time-warp.js','./js/cacti.js','./js/pterosaur.js',
            './js/dinosaur.js','./js/restart.js','./js/engine.js','./js/background.js','./js/game.js'])
        .pipe(concat('dinosaur.js'))
        .pipe(gulp.dest('./dist'))
        .pipe(rename('dinosaur.min.js'))
        .pipe(uglify())
        .pipe(gulp.dest('./dist'));
});

/* .run方法关联 */
gulp.task('default', function () {
    gulp.run('lint','scripts');
    gulp.watch('.js/*.js',function () {
        gulp.run('lint','scripts');
    });
});





