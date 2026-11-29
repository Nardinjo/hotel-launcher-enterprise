package com.hle.launcher.enrollment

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
import kotlinx.coroutines.launch

/** D-pad friendly form where the installer types the enrollment code shown in the web admin. */
class EnrollmentActivity : FragmentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null) {
            GuidedStepSupportFragment.addAsRoot(this, EnrollmentFragment(), android.R.id.content)
        }
    }
}

class EnrollmentFragment : GuidedStepSupportFragment() {
    private val container get() = requireActivity().application.container
    private var busy = false

    override fun onCreateGuidance(savedInstanceState: Bundle?) = GuidanceStylist.Guidance(
        getString(R.string.enroll_title),
        getString(R.string.enroll_description),
        getString(R.string.settings_breadcrumb),
        null,
    )

    override fun onCreateActions(actions: MutableList<GuidedAction>, savedInstanceState: Bundle?) {
        actions += GuidedAction.Builder(requireContext())
            .id(ACTION_CODE)
            .title(getString(R.string.enroll_code_label))
            .description("")
            .descriptionEditable(true)
            .descriptionEditInputType(InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS)
            .build()
        actions += GuidedAction.Builder(requireContext()).id(ACTION_ENROLL).title(getString(R.string.enroll_submit)).build()
        actions += GuidedAction.Builder(requireContext()).id(ACTION_CANCEL).title(getString(R.string.settings_cancel)).build()
    }

    override fun onGuidedActionClicked(action: GuidedAction) {
        when (action.id) {
            ACTION_ENROLL -> enroll(findActionById(ACTION_CODE)?.description?.toString().orEmpty())
            ACTION_CANCEL -> requireActivity().finish()
        }
    }

    private fun enroll(code: String) {
        if (busy) return
        busy = true
        toast(getString(R.string.enroll_in_progress))
        lifecycleScope.launch {
            val message = when (val result = container.enrollment.enroll(code)) {
                is EnrollmentResult.Enrolled -> getString(R.string.enroll_success, result.hotelName)
                EnrollmentResult.NoServer -> getString(R.string.enroll_no_server)
                EnrollmentResult.InvalidCode -> getString(R.string.enroll_invalid_code)
                is EnrollmentResult.Rejected -> getString(R.string.enroll_rejected, result.message)
                is EnrollmentResult.NetworkError -> getString(R.string.settings_unreachable, result.message)
            }
            busy = false
            toast(message)
            if (container.credentials.current() != null) requireActivity().finish()
        }
    }

    private fun toast(message: String) = Toast.makeText(requireContext(), message, Toast.LENGTH_LONG).show()

    private companion object {
        const val ACTION_CODE = 1L
        const val ACTION_ENROLL = 2L
        const val ACTION_CANCEL = 3L
    }
}
