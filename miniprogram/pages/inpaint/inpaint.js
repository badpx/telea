// pages/inpaint/inpaint.js
Page({
  data: {
    wasmModule: null,
    wasmMemory: null,
    imageLoaded: false,
    loading: false,
    brushSize: 20,
    canvasWidth: 0,
    canvasHeight: 0,
    originalImageData: null,
    resultImageData: null,
    lastX: 0,
    lastY: 0,
    isDrawing: false
  },

  // Canvas 2D 上下文
  imgCanvas: null,
  imgCtx: null,
  maskCanvas: null,
  maskCtx: null,

  onLoad() {
    this.loadWasm()
  },

  /**
   * 加载 WebAssembly 模块
   */
  async loadWasm() {
    try {
      const wasmPath = '/wasm/telea.wasm'

      const result = await new Promise((resolve, reject) => {
        wx.request({
          url: wasmPath,
          responseType: 'arraybuffer',
          success: (res) => resolve(res.data),
          fail: reject
        })
      })

      const { instance } = await WebAssembly.instantiate(result, {
        env: {} // Zig freestanding 不需要特殊 imports
      })

      this.setData({
        wasmModule: instance.exports,
        wasmMemory: instance.exports.memory
      })

      console.log('WASM 加载成功')
    } catch (err) {
      console.error('WASM 加载失败:', err)
      wx.showToast({
        title: 'WASM加载失败',
        icon: 'none'
      })
    }
  },

  /**
   * 获取 Canvas 2D 上下文（新 API）
   */
  async getCanvasContext(selector) {
    return new Promise((resolve) => {
      const query = wx.createSelectorQuery().in(this)
      query
        .select(`#${selector}`)
        .fields({ node: true, size: true })
        .exec((res) => {
          const canvas = res[0].node
          const ctx = canvas.getContext('2d')

          // 设置 Canvas 实际渲染尺寸
          const dpr = wx.getSystemInfoSync().pixelRatio
          canvas.width = res[0].width * dpr
          canvas.height = res[0].height * dpr
          ctx.scale(dpr, dpr)

          resolve({ canvas, ctx, width: canvas.width, height: canvas.height })
        })
    })
  },

  /**
   * 选择图片
   */
  chooseImage() {
    wx.chooseImage({
      count: 1,
      sizeType: ['compressed'],
      sourceType: ['album', 'camera'],
      success: (res) => {
        this.loadImage(res.tempFilePaths[0])
      }
    })
  },

  /**
   * 加载图片到 Canvas
   */
  async loadImage(imagePath) {
    wx.showLoading({ title: '加载中...' })

    try {
      const info = await this.getImageInfo(imagePath)

      // 限制图片尺寸（最大 800px）
      let width = info.width
      let height = info.height
      const maxDim = 800

      if (width > maxDim || height > maxDim) {
        const scale = maxDim / Math.max(width, height)
        width = Math.floor(width * scale)
        height = Math.floor(height * scale)
      }

      // 计算显示尺寸（逻辑像素）
      const dpr = wx.getSystemInfoSync().pixelRatio
      const displayWidth = width / dpr
      const displayHeight = height / dpr

      this.setData({
        canvasWidth: displayWidth,
        canvasHeight: displayHeight,
        imageLoaded: true
      })

      // 等待视图更新后初始化 Canvas
      await this.sleep(100)
      await this.initCanvas()
      await this.drawImageToCanvas(imagePath, width, height)

      wx.hideLoading()
    } catch (err) {
      console.error('加载图片失败:', err)
      wx.hideLoading()
      wx.showToast({
        title: '加载图片失败',
        icon: 'none'
      })
    }
  },

  /**
   * 初始化 Canvas 上下文
   */
  async initCanvas() {
    // 初始化图像层 Canvas
    const imgResult = await this.getCanvasContext('imgCanvas')
    this.imgCanvas = imgResult.canvas
    this.imgCtx = imgResult.ctx

    // 初始化涂抹层 Canvas
    const maskResult = await this.getCanvasContext('maskCanvas')
    this.maskCanvas = maskResult.canvas
    this.maskCtx = maskResult.ctx

    console.log('Canvas 初始化成功', {
      img: { w: this.imgCanvas.width, h: this.imgCanvas.height },
      mask: { w: this.maskCanvas.width, h: this.maskCanvas.height }
    })
  },

  /**
   * 将图片绘制到 Canvas（新 API）
   */
  async drawImageToCanvas(imagePath, width, height) {
    // 使用 Canvas 2D API 的 createImage 加载图片
    const img = this.imgCanvas.createImage()

    await new Promise((resolve, reject) => {
      img.onload = resolve
      img.onerror = reject
      img.src = imagePath
    })

    // 计算实际绘制尺寸（逻辑像素）
    const dpr = wx.getSystemInfoSync().pixelRatio
    const drawWidth = width / dpr
    const drawHeight = height / dpr

    // 绘制图片
    this.imgCtx.clearRect(0, 0, drawWidth, drawHeight)
    this.imgCtx.drawImage(img, 0, 0, drawWidth, drawHeight)

    // 保存原始图像数据
    this.data.originalImageData = this.imgCtx.getImageData(
      0, 0,
      this.imgCanvas.width,
      this.imgCanvas.height
    )

    // 清空涂抹层
    this.maskCtx.clearRect(0, 0, drawWidth, drawHeight)
  },

  /**
   * 获取图片信息
   */
  getImageInfo(src) {
    return new Promise((resolve, reject) => {
      wx.getImageInfo({
        src,
        success: resolve,
        fail: reject
      })
    })
  },

  /**
   * 延迟函数
   */
  sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms))
  },

  /**
   * 画笔大小改变
   */
  onBrushSizeChange(e) {
    this.setData({
      brushSize: e.detail.value
    })
  },

  /**
   * 触摸开始
   */
  onTouchStart(e) {
    if (!this.data.imageLoaded || this.data.loading || !this.maskCtx) return

    const touch = e.touches[0]
    this.setData({
      isDrawing: true,
      lastX: touch.x,
      lastY: touch.y
    })
  },

  /**
   * 触摸移动（绘制涂抹）
   */
  onTouchMove(e) {
    if (!this.data.isDrawing || !this.maskCtx) return

    const touch = e.touches[0]
    const ctx = this.maskCtx

    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.lineWidth = this.data.brushSize
    ctx.strokeStyle = 'rgba(255, 0, 0, 1)'

    ctx.beginPath()
    ctx.moveTo(this.data.lastX, this.data.lastY)
    ctx.lineTo(touch.x, touch.y)
    ctx.stroke()

    this.setData({
      lastX: touch.x,
      lastY: touch.y
    })
  },

  /**
   * 触摸结束
   */
  onTouchEnd() {
    this.setData({
      isDrawing: false
    })
  },

  /**
   * 执行图像修复
   */
  async runInpaint() {
    if (!this.data.wasmModule || !this.data.originalImageData || !this.imgCtx || !this.maskCtx) {
      wx.showToast({
        title: 'WASM未就绪',
        icon: 'none'
      })
      return
    }

    this.setData({ loading: true })
    wx.showLoading({ title: '修复中...' })

    // 使用 setTimeout 让 UI 有时间更新
    setTimeout(async () => {
      try {
        const width = this.imgCanvas.width
        const height = this.imgCanvas.height
        const numPixels = width * height

        // 获取当前图像数据（使用新 Canvas 2D API）
        const imgData = this.imgCtx.getImageData(0, 0, width, height)

        // 获取涂抹 Mask 数据
        const maskData = this.maskCtx.getImageData(0, 0, width, height)

        // 准备 Mask 缓冲区（单通道）
        const maskBuffer = new Uint8Array(numPixels)
        for (let i = 0; i < numPixels; i++) {
          // 检查 Alpha 通道
          if (maskData.data[i * 4 + 3] > 0) {
            maskBuffer[i] = 255
          } else {
            maskBuffer[i] = 0
          }
        }

        // 申请 WASM 内存
        const imgPtr = this.data.wasmModule.alloc(numPixels * 4)
        const maskPtr = this.data.wasmModule.alloc(numPixels)

        // 拷贝数据到 WASM 内存
        const wasmHeap = new Uint8Array(this.data.wasmMemory.buffer)
        wasmHeap.set(new Uint8Array(imgData.data.buffer), imgPtr)
        wasmHeap.set(maskBuffer, maskPtr)

        // 执行修复算法
        this.data.wasmModule.inpaint(width, height, imgPtr, maskPtr, 5.0)

        // 获取结果（重要：内存可能增长，需要重新获取）
        const resultHeap = new Uint8Array(this.data.wasmMemory.buffer)
        const resultBytes = resultHeap.slice(imgPtr, imgPtr + numPixels * 4)

        // 创建新的 ImageData
        const resultImageData = new ImageData(
          new Uint8ClampedArray(resultBytes),
          width,
          height
        )

        // 更新 Canvas（使用新 API 直接 putImageData）
        this.imgCtx.putImageData(resultImageData, 0, 0)

        // 清除涂抹层
        const dpr = wx.getSystemInfoSync().pixelRatio
        this.maskCtx.clearRect(0, 0, width / dpr, height / dpr)

        // 释放 WASM 内存
        this.data.wasmModule.dealloc(imgPtr, numPixels * 4)
        this.data.wasmModule.dealloc(maskPtr, numPixels)

        // 保存结果
        this.data.resultImageData = resultImageData

        wx.hideLoading()
        wx.showToast({
          title: '修复完成',
          icon: 'success'
        })
      } catch (err) {
        console.error('修复失败:', err)
        wx.showToast({
          title: '修复失败: ' + err.message,
          icon: 'none',
          duration: 3000
        })
      } finally {
        this.setData({ loading: false })
        wx.hideLoading()
      }
    }, 50)
  },

  /**
   * 重置图像
   */
  resetImage() {
    if (!this.data.originalImageData || !this.imgCtx || !this.maskCtx) return

    // 使用新 API 直接恢复原始图像数据
    this.imgCtx.putImageData(this.data.originalImageData, 0, 0)

    // 清除涂抹层
    const dpr = wx.getSystemInfoSync().pixelRatio
    const width = this.imgCanvas.width / dpr
    const height = this.imgCanvas.height / dpr
    this.maskCtx.clearRect(0, 0, width, height)

    this.data.resultImageData = null
  }
})
