package expo.modules.habitsexport

import android.app.Activity
import android.content.ContentResolver
import android.content.Intent
import android.net.Uri
import android.provider.DocumentsContract
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.IOException
import java.util.concurrent.Executors

class HabitsExportModule : Module() {
  private val gate = ExportGate()
  private val worker = Executors.newSingleThreadExecutor()
  private data class Save(val id: Int, val chunks: List<String>, val promise: Promise)
  private var current: Save? = null
  private var writing = false

  override fun definition() = ModuleDefinition {
    Name("HabitsExport")

    // Called in the same JS turn as save. A synchronous cancel can therefore
    // invalidate the operation even before Expo dispatches its AsyncFunction.
    Function("reserve") { gate.reserve() }
    Function("cancel") { cancelSave() }

    AsyncFunction("save") { name: String, mime: String, chunks: List<String>, ticket: String, promise: Promise ->
      val job = start(ticket, chunks, promise)
      if (job == null) {
        if (ticket.isEmpty()) promise.reject("ERR_EXPORT_BUSY", "Export already active", null)
        else promise.resolve(false)
        return@AsyncFunction
      }
      val activity = appContext.currentActivity
      if (activity == null || chunks.isEmpty() || !ExportGate.valid(name, mime)) {
        fail(job)
        return@AsyncFunction
      }
      activity.runOnUiThread {
        if (!gate.active(job.id)) return@runOnUiThread
        try {
          val intent = Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(mime)
            .putExtra(Intent.EXTRA_TITLE, name)
          @Suppress("DEPRECATION")
          activity.startActivityForResult(intent, job.id)
        } catch (_: Exception) {
          fail(job)
        }
      }
    }

    OnActivityResult { activity, result ->
      val job = claim(result.requestCode) ?: return@OnActivityResult
      val uri = result.data?.data
      when {
        result.resultCode == Activity.RESULT_CANCELED -> finish(job, false)
        result.resultCode != Activity.RESULT_OK || uri == null ||
          uri.scheme != ContentResolver.SCHEME_CONTENT -> fail(job)
        else -> {
          val resolver = activity.applicationContext.contentResolver
          try {
            worker.execute { write(job, resolver, uri) }
          } catch (_: Exception) {
            fail(job)
          }
        }
      }
    }
    OnActivityDestroys { cancelSave() }
    OnDestroy {
      cancelSave()
      worker.shutdown()
    }
  }

  @Synchronized
  private fun start(ticket: String, chunks: List<String>, promise: Promise): Save? {
    val id = gate.start(ticket)
    if (id == 0) return null
    return Save(id, chunks, promise).also { current = it }
  }

  @Synchronized
  private fun claim(code: Int): Save? {
    val job = current ?: return null
    if (writing || job.id != code) return null
    writing = true
    return job
  }

  @Synchronized
  private fun cancelSave() {
    val job = current
    gate.clear()
    current = null
    writing = false
    job?.promise?.resolve(false)
  }

  @Synchronized
  private fun finish(job: Save, saved: Boolean): Boolean {
    if (current !== job) return false
    gate.clear()
    current = null
    writing = false
    job.promise.resolve(saved)
    return true
  }

  @Synchronized
  private fun fail(job: Save) {
    if (current !== job) return
    gate.clear()
    current = null
    writing = false
    job.promise.reject("ERR_EXPORT_WRITE", "Could not save export", null)
  }

  private fun write(job: Save, resolver: ContentResolver, uri: Uri) {
    try {
      if (!gate.active(job.id)) return
      val stream = resolver.openOutputStream(uri, "w") ?: throw IOException()
      gate.write(job.id, job.chunks, stream)
      if (finish(job, true)) return
    } catch (_: Exception) {
      // Provider messages can include sensitive document paths.
    }
    // ACTION_CREATE_DOCUMENT creates a new document. Remove only that URI
    // when the provider permits it. Never request a persistent grant.
    try {
      DocumentsContract.deleteDocument(resolver, uri)
    } catch (_: Exception) {
      // The caller warns the user that the destination may be incomplete.
    }
    fail(job)
  }
}
