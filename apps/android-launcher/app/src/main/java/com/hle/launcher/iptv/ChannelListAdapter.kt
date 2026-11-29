package com.hle.launcher.iptv

import android.annotation.SuppressLint
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import androidx.recyclerview.widget.RecyclerView
import com.hle.launcher.databinding.ItemChannelBinding
import java.util.Locale

/** The channel list overlay: number, name and what is on now. */
class ChannelListAdapter(private val onPick: (LiveChannel) -> Unit) : RecyclerView.Adapter<ChannelListAdapter.Holder>() {
    private var channels: List<LiveChannel> = emptyList()
    private var nowTitle: (String) -> String? = { null }
    private var currentId: String? = null

    class Holder(val binding: ItemChannelBinding) : RecyclerView.ViewHolder(binding.root)

    // The list is small (a hotel lineup) and every row can change with the guide, so a full refresh is fine.
    @SuppressLint("NotifyDataSetChanged")
    fun update(channels: List<LiveChannel>, currentId: String?, nowTitle: (String) -> String?) {
        this.channels = channels
        this.currentId = currentId
        this.nowTitle = nowTitle
        notifyDataSetChanged()
    }

    fun positionOf(id: String?): Int = channels.indexOfFirst { it.id == id }.coerceAtLeast(0)

    override fun getItemCount() = channels.size

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int) =
        Holder(ItemChannelBinding.inflate(LayoutInflater.from(parent.context), parent, false))

    override fun onBindViewHolder(holder: Holder, position: Int) {
        val channel = channels[position]
        holder.binding.number.text = String.format(Locale.getDefault(), "%d", channel.number)
        holder.binding.name.text = channel.name
        val now = nowTitle(channel.id)
        holder.binding.now.text = now
        holder.binding.now.visibility = if (now != null) View.VISIBLE else View.GONE
        holder.binding.root.isSelected = channel.id == currentId
        holder.binding.root.setOnClickListener { onPick(channel) }
    }
}
