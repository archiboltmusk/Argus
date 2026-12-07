package com.lagradost.cloudstream3.utils

import com.lagradost.cloudstream3.mvvm.logError
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.concurrent.CopyOnWriteArrayList

object Coroutines {
    private val mainScope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private val ioScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    fun main(work: suspend () -> Unit): Job = mainScope.launch {
        try {
            work()
        } catch (cancel: CancellationException) {
            throw cancel
        } catch (throwable: Throwable) {
            logError(throwable)
        }
    }

    fun ioSafe(work: suspend () -> Unit): Job = ioScope.launch {
        try {
            work()
        } catch (cancel: CancellationException) {
            throw cancel
        } catch (throwable: Throwable) {
            logError(throwable)
        }
    }

    suspend fun <T> ioWork(work: suspend () -> T): T = withContext(Dispatchers.IO) {
        work()
    }

    suspend fun <T> ioWorkSafe(work: suspend () -> T): T? = withContext(Dispatchers.IO) {
        try {
            work()
        } catch (cancel: CancellationException) {
            throw cancel
        } catch (throwable: Throwable) {
            logError(throwable)
            null
        }
    }

    suspend fun <T> mainWork(work: suspend () -> T): T = withContext(Dispatchers.Main) {
        work()
    }

    fun runOnMainThread(work: () -> Unit): Job = mainScope.launch {
        try {
            work()
        } catch (throwable: Throwable) {
            logError(throwable)
        }
    }

    fun <T> threadSafeListOf(vararg items: T): MutableList<T> =
        CopyOnWriteArrayList(items.toList())
}
