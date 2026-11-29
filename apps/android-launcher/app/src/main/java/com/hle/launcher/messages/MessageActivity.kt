package com.hle.launcher.messages

import android.os.Bundle
import android.view.View
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import com.hle.launcher.R
import com.hle.launcher.container
import com.hle.launcher.databinding.ActivityMessageBinding
import com.hle.launcher.network.DeviceConfig.Message
import kotlinx.coroutines.launch

/**
 * The guest's messages from the hotel, one at a time, newest first. Opens by itself on a new
 * message, or from the home screen's Messages button. Showing a message marks it read.
 */
class MessageActivity : AppCompatActivity() {
    private lateinit var binding: ActivityMessageBinding
    private val center get() = application.container.messages
    private var currentId: String? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityMessageBinding.inflate(layoutInflater)
        setContentView(binding.root)
        currentId = savedInstanceState?.getString(MessageCenter.EXTRA_MESSAGE_ID) ?: intent.getStringExtra(MessageCenter.EXTRA_MESSAGE_ID)
        binding.messagePrevious.setOnClickListener { step(-1) }
        binding.messageNext.setOnClickListener { step(1) }
        binding.messageClose.setOnClickListener { finish() }
        binding.messageClose.requestFocus()

        lifecycleScope.launch {
            repeatOnLifecycle(Lifecycle.State.STARTED) {
                center.inbox.collect { render() }
            }
        }
    }

    override fun onNewIntent(intent: android.content.Intent) {
        super.onNewIntent(intent)
        intent.getStringExtra(MessageCenter.EXTRA_MESSAGE_ID)?.let {
            currentId = it
            render()
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putString(MessageCenter.EXTRA_MESSAGE_ID, currentId)
    }

    private fun messages(): List<Message> = center.inbox.value.inbox

    private fun step(by: Int) {
        val list = messages()
        val index = list.indexOfFirst { it.id == currentId }
        val next = list.getOrNull(index + by) ?: return
        currentId = next.id
        render()
    }

    private fun render() {
        val list = messages()
        // Withdrawn, expired or the guest checked out: nothing left to show.
        if (list.isEmpty()) {
            finish()
            return
        }
        val index = list.indexOfFirst { it.id == currentId }.takeIf { it >= 0 } ?: 0
        val message = list[index]
        currentId = message.id
        binding.messageTitle.text = message.title
        binding.messageBody.text = message.body
        binding.messageScroll.scrollTo(0, 0)
        binding.messagePosition.text = getString(R.string.message_position, index + 1, list.size)
        binding.messagePosition.visibility = if (list.size > 1) View.VISIBLE else View.GONE
        val sent = formatSent(message.sentAt, center.inbox.value.timeZone)
        binding.messageTime.text = sent?.let { getString(R.string.message_received, it) }
        binding.messageTime.visibility = if (sent != null) View.VISIBLE else View.GONE
        binding.messagePrevious.visibility = if (index > 0) View.VISIBLE else View.GONE
        binding.messageNext.visibility = if (index < list.size - 1) View.VISIBLE else View.GONE
        if (!message.read) center.markRead(message.id)
    }
}
