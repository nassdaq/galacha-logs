package com.galacha.reactnative

import android.graphics.Color
import android.view.View
import android.view.ViewGroup
import android.widget.EditText

class PrivacyMask(private val maskTextInputs: Boolean) {
  private var maskViewTags: Set<Int> = emptySet()
  private val overlayViews = mutableListOf<View>()

  fun setMaskViewTags(tags: Set<Int>) {
    maskViewTags = tags
  }

  fun applyMask(rootView: View) {
    if (rootView !is ViewGroup) return
    val rectsToMask = mutableListOf<View>()

    // Tagged views
    for (tag in maskViewTags) {
      val view = rootView.findViewWithTag<View>(tag)
      if (view != null && view.visibility == View.VISIBLE) {
        rectsToMask.add(view)
      }
    }

    // Auto-mask text inputs
    if (maskTextInputs) {
      collectEditTexts(rootView, rectsToMask)
    }

    for (targetView in rectsToMask) {
      val overlay = View(rootView.context).apply {
        setBackgroundColor(Color.GRAY)
        val loc = IntArray(2)
        targetView.getLocationInWindow(loc)
        val rootLoc = IntArray(2)
        rootView.getLocationInWindow(rootLoc)
        x = (loc[0] - rootLoc[0]).toFloat()
        y = (loc[1] - rootLoc[1]).toFloat()
        layoutParams = ViewGroup.LayoutParams(targetView.width, targetView.height)
        elevation = 9999f
      }
      rootView.addView(overlay)
      overlayViews.add(overlay)
    }
  }

  fun removeMask(rootView: View) {
    if (rootView !is ViewGroup) return
    for (overlay in overlayViews) {
      rootView.removeView(overlay)
    }
    overlayViews.clear()
  }

  private fun collectEditTexts(view: View, list: MutableList<View>) {
    if (view is EditText && view.visibility == View.VISIBLE) {
      list.add(view)
    }
    if (view is ViewGroup) {
      for (i in 0 until view.childCount) {
        collectEditTexts(view.getChildAt(i), list)
      }
    }
  }
}
