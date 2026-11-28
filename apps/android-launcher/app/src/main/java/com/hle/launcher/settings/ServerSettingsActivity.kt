package com.hle.launcher.settings

import android.os.Bundle
import android.text.InputType
import android.widget.Toast
import androidx.fragment.app.FragmentActivity
import androidx.leanback.app.GuidedStepSupportFragment
import androidx.leanback.widget.GuidanceStylist
import androidx.leanback.widget.GuidedAction
import androidx.lifecycle.lifecycleScope
import com.hle.launcher.R
import com.hle.launcher.container
import com.hle.launcher.network.ServerStatus
import kotlinx.coroutines.launch

/** D-pad friendly form for installers to point the TV at the management server. */
class ServerSettingsActivity : FragmentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null) {
            GuidedStepSupportFragment.addAsRoot(this, ServerSettingsFragment(), android.R.id.content)
        }
    }
}

class ServerSettingsFragment : GuidedStepSupportFragment() {
    private val container get() = requireActivity().application.container

    override fun onCreateGuidance(savedInstanceState: Bundle?) = GuidanceStylist.Guidance(
        getString(R.string.settings_title),
        getString(R.string.settings_description),
        getString(R.string.settings_breadcrumb),
        null,
    )

    override fun onCreateActions(actions: MutableList<GuidedAction>, savedInstanceState: Bundle?) {
        actions += GuidedAction.Builder(requireContext())
            .id(ACTION_URL)
            .title(getString(R.string.settings_url_label))
            .description("")
            .descriptionEditable(true)
            .descriptionEditInputType(InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI)
            .build()
        actions += GuidedAction.Builder(requireContext()).id(ACTION_SAVE).title(getString(R.string.settings_test_and_save)).build()
        actions += GuidedAction.Builder(requireContext()).id(ACTION_CANCEL).title(getString(R.string.settings_cancel)).build()

        lifecycleScope.launch {
            val current = container.serverConfig.current().orEmpty()
            findActionById(ACTION_URL)?.let {
                it.description = current
                notifyActionChanged(findActionPositionById(ACTION_URL))
            }
        }
    }

    override fun onGuidedActionClicked(action: GuidedAction) {
        when (action.id) {
            ACTION_SAVE -> testAndSave(findActionById(ACTION_URL)?.description?.toString().orEmpty())
            ACTION_CANCEL -> requireActivity().finish()
        }
    }

    private fun testAndSave(input: String) {
        val url = ServerUrl.normalize(input)
        if (url == null) {
            toast(getString(R.string.settings_invalid_url))
            return
        }
        lifecycleScope.launch {
            when (val status = container.serverProbe.check(url)) {
                is ServerStatus.Online -> {
                    container.serverConfig.save(url)
                    container.credentials.clearIfServerChanged(url)
                    toast(getString(R.string.settings_saved))
                    requireActivity().finish()
                }
                is ServerStatus.Offline -> toast(getString(R.string.settings_unreachable, status.reason))
                else -> Unit
            }
        }
    }

    private fun toast(message: String) = Toast.makeText(requireContext(), message, Toast.LENGTH_LONG).show()

    private companion object {
        const val ACTION_URL = 1L
        const val ACTION_SAVE = 2L
        const val ACTION_CANCEL = 3L
    }
}
