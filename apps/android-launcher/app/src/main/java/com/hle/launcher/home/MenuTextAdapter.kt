package com.hle.launcher.home

import android.view.LayoutInflater
import android.view.ViewGroup
import android.view.animation.DecelerateInterpolator
import androidx.core.content.ContextCompat
import androidx.recyclerview.widget.DiffUtil
import androidx.recyclerview.widget.ListAdapter
import androidx.recyclerview.widget.RecyclerView
import com.hle.launcher.R
import com.hle.launcher.databinding.ItemMenuTextBinding
import com.hle.launcher.ui.Luxury

/**
 * The guest menu of the "full photo" layout: a slim list of names on the left of the screen. The
 * focused name grows a little, turns ivory and gets a short gold line before it, while the photo
 * behind changes to the item's own photo (LauncherActivity.onCardFocus).
 */
class MenuTextAdapter(
    private val onOpen: (MenuEntry) -> Unit,
    /** An item gained (true) or lost (false) the focus. */
    private val onFocus: (MenuEntry, Boolean) -> Unit = { _, _ -> },
) : ListAdapter<MenuEntry, MenuTextAdapter.Holder>(DIFF) {
    class Holder(val binding: ItemMenuTextBinding) : RecyclerView.ViewHolder(binding.root) {
        var entry: MenuEntry? = null
    }

    init {
        setHasStableIds(true)
    }

    override fun getItemId(position: Int): Long = getItem(position).id.hashCode().toLong()

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): Holder {
        val holder = Holder(ItemMenuTextBinding.inflate(LayoutInflater.from(parent.context), parent, false))
        Luxury.display(holder.binding.title)
        val ease = DecelerateInterpolator(2f)
        holder.itemView.setOnFocusChangeListener { _, focused ->
            paint(holder, focused)
            // Grow from the start edge, so the names stay aligned.
            holder.binding.title.pivotX = if (holder.itemView.layoutDirection == android.view.View.LAYOUT_DIRECTION_RTL) holder.binding.title.width.toFloat() else 0f
            holder.binding.title.pivotY = holder.binding.title.height / 2f
            val s = if (focused) FOCUS_SCALE else 1f
            holder.binding.title.animate().scaleX(s).scaleY(s).setDuration(200L).setInterpolator(ease).start()
            holder.entry?.let { onFocus(it, focused) }
        }
        return holder
    }

    override fun onBindViewHolder(holder: Holder, position: Int) {
        val entry = getItem(position)
        holder.entry = entry
        holder.binding.title.text = entry.title
        holder.itemView.contentDescription = listOfNotNull(entry.title, entry.subtitle).joinToString(", ")
        holder.itemView.setOnClickListener { onOpen(entry) }
        paint(holder, holder.itemView.isFocused)
    }

    private fun paint(holder: Holder, focused: Boolean) {
        val context = holder.itemView.context
        holder.binding.title.setTextColor(ContextCompat.getColor(context, if (focused) R.color.ivory else R.color.menu_text_idle))
        holder.binding.dash.visibility = if (focused) android.view.View.VISIBLE else android.view.View.INVISIBLE
    }

    private companion object {
        const val FOCUS_SCALE = 1.22f
        val DIFF = object : DiffUtil.ItemCallback<MenuEntry>() {
            override fun areItemsTheSame(a: MenuEntry, b: MenuEntry) = a.id == b.id
            override fun areContentsTheSame(a: MenuEntry, b: MenuEntry) = a == b
        }
    }
}
